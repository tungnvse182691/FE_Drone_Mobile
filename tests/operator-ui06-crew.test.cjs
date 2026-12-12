const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const {drone,id,task}=require('./package45-drone.test.cjs');
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const flatten=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
for(const [status,tone,label] of [
 ['NEW_ASSIGNED','warning','Mới giao'],['Reassigned','warning','Được giao lại'],
 ['Accepted','accent','Đã nhận'],['IN_PROGRESS','accent','Đang thực hiện'],
 ['Submitted','info','Đã nộp'],['COMPLETED','success','Hoàn tất'],
 ['SUPPLEMENT_REQUIRED','warning','Cần bổ sung'],['Rejected','danger','Đã từ chối'],
 ['CANCELLED','danger','Đã huỷ'],['POSTPONED','warning','Tạm hoãn'],['FUTURE','neutral','Đang cập nhật']
])test('UI06 Operator row maps server status '+status+' to V4 glyph and readable label',()=>{
 const t={...task,status};let taps=0;
 const s=screen('src/components/drone/OperatorTaskRow.tsx',{exportName:'OperatorTaskRow',props:{task:t,onPress:()=>taps++}});
 s.render();
 const semantic=s.h.load('src/design-tokens.ts').getRoadGuardTheme().tones[tone];
 const row=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityRole==='button');
 assert.equal(flatten(row.props.style({pressed:false})).borderLeftWidth,undefined);
 const glyph=s.nodes().find(n=>n.type==='View'&&flatten(n.props.style).backgroundColor===semantic.background);
 assert.equal(flatten(glyph.props.style).width,40);
 assert.ok(s.nodes().some(n=>n.type==='MaterialIcons'&&n.props.color===semantic.foreground));
 assert.match(text(s),new RegExp(label));
 row.props.onPress();assert.equal(taps,1);assert.equal(t.status,status);s.unmount();
});

test('UI06 Detail keeps raw identities and versions in expanded technical content only',async()=>{
 const s=drone('request-detail',{getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"v1"'}),getOperatorWorkPackageReal:async()=>({data:{task,geometryRefs:[],scopeVersion:'raw-scope-version',accessPoint:null}})},{params:{taskId:task.id}});
 s.render();await s.flush();assert.doesNotMatch(text(s),/raw-scope-version/);assert.ok(!text(s).includes(task.id));
 assert.doesNotMatch(text(s),/Điểm tiếp cận|Dẫn đường bằng Google Maps/);
 s.nodes().find(n=>n.props.accessibilityLabel==='Thông tin kỹ thuật').props.onPress();await s.flush();
 assert.ok(text(s).includes(`${task.id.slice(0,8)}…${task.id.slice(-8)}`));assert.match(text(s),/raw-scope-version/);
 s.nodes().find(n=>n.props.accessibilityLabel==='Xem mã máy chủ đầy đủ').props.onPress();await s.flush();
 assert.ok(text(s).includes(task.id));assert.ok(s.nodes().some(n=>n.type==='Text'&&n.props.selectable===true&&n.props.children[0]===task.id));s.unmount();
});

test('UI06 Upload uses compact file rows without invented preview or location metadata',async()=>{
 const s=drone('upload',{}, {params:{taskId:task.id}});s.render();await s.flush();
 assert.doesNotMatch(text(s),/Chưa có ảnh xem trước/);assert.doesNotMatch(text(s),/Chưa được máy chủ xác minh/);
 assert.doesNotMatch(text(s),/Tọa độ ghi hình:|Ghi chú hiện trường/);assert.match(text(s),/Video MP4/);assert.doesNotMatch(text(s),/Dữ liệu GPS · SRT|Không bắt buộc/);
 assert.ok(s.nodes().some(n=>n.type==='RecordingDateTimeField'));
 const submit=s.nodes().find(n=>n.type==='Button'&&n.props.title==='Nộp bộ dữ liệu 4K RGB');assert.equal(submit.props.disabled,true);assert.equal(submit.props.appearance,'warm');assert.equal(submit.props.style?.backgroundColor,undefined,'disabled palette must come from Button');assert.equal(submit.props.variant,'primary');
 const reason=s.nodes().find(n=>n.props.testID==='dataset-submit-requirement');assert.ok(reason,'disabled dataset submission must explain the next requirement');
 assert.match(text(s),/Chọn video MP4 trước khi nộp\./);
 assert.ok(!s.nodes().some(n=>n.type==='MaterialIcons'&&n.props.name==='check-circle'));s.unmount();
});

for(const [operation,status,reason] of [['accept','SUBMITTED','kiểm tra quyền nhận nhiệm vụ'],['decline','NEW_ASSIGNED','Cần nhập lý do thực tế']])test('UI06 command lock explains '+operation+' condition without preparing or dispatching',async()=>{
 let mutations=0;
 const s=screen('src/components/drone/DroneTaskCommandPanel.tsx',{exportName:'DroneTaskCommandPanel',props:{taskId:task.id,operation},modules:{
 '../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture:()=>()=>true})},
 '../../api/droneTaskJournal':{openDroneTaskJournal:async()=>({read:async()=>null,readCurrent:async()=>({...task,status}),prepare:async()=>mutations++,dispatch:async()=>mutations++,close(){}})},'../Card':{Card:'Card'},'../Button':{Button:'Button'}
 }});s.render();await s.flush();assert.ok(s.nodes().some(n=>n.props.testID==='command-disabled-reason'));assert.match(text(s),new RegExp(reason));
 const button=s.nodes().find(n=>n.type==='Button'&&/Chuẩn bị tiếp nhận|Lưu yêu cầu từ chối/.test(n.props.title));assert.equal(button.props.disabled,true);assert.equal(mutations,0);s.unmount();
});
