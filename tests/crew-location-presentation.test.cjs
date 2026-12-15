const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./helpers/roadfe-screen.cjs');
const task={id:'task',projectId:'project',crewId:'crew',assignmentId:'assignment',assignmentStatus:'ACTIVE',version:'v1',route_code:'',section_name:'',chainage:'',coordinates:null};
const cached={...task,detail:{assignedToUserId:'crew',assignmentId:'assignment'},coordinates:{latitude:10.802598035,longitude:106.572300323}};
test('summary absence does not claim that the assigned task has no location',()=>{
 const p=harness().load('src/utils/crew-task-location.ts');
 assert.equal(p.crewTaskLocationLabel(task),'Mở nhiệm vụ để xem vị trí');
 assert.equal(p.crewTaskLocationLabel({...task,detail:{defectTarget:null}}),'Chưa có tọa độ dẫn đường');
 assert.equal(p.crewTaskLocationLabel({...task,coordinates:cached.coordinates}),'10.802598° B · 106.572300° Đ');
 assert.equal(p.crewTaskLocationLabel({...task,coordinates:{latitude:-10,longitude:-106}}),'10.000000° N · 106.000000° T');
 assert.equal(p.crewTaskLocationLabel({...task,coordinates:{latitude:NaN,longitude:106}}),'Mở nhiệm vụ để xem vị trí');
});
test('cached location requires same current task, actor, assignment and version; it never grants detail authority',()=>{
 const p=harness().load('src/utils/crew-task-location.ts');
 const shown=p.crewTaskWithCachedLocation(task,cached,'crew');
 assert.deepEqual(shown.coordinates,cached.coordinates);
 assert.equal(shown.detail,undefined);assert.equal(shown.etag,undefined);assert.equal(shown.version,'v1');
 for(const change of [{id:'other'},{projectId:'other'},{crewId:'other'},{assignmentId:'other'},{version:'v2'},{isHistory:true},{detail:{assignedToUserId:'other',assignmentId:'assignment'}},{detail:{assignedToUserId:'crew',assignmentId:'other'}},{coordinates:{latitude:91,longitude:106}}]){
  assert.equal(p.crewTaskWithCachedLocation(task,{...cached,...change},'crew').coordinates,null);
 }
 assert.equal(p.crewTaskWithCachedLocation({...task,isHistory:true},cached,'crew').coordinates,null);
 assert.equal(p.crewTaskWithCachedLocation({...task,version:''},{...cached,version:''},'crew').coordinates,null);
 assert.equal(p.crewTaskWithCachedLocation({...task,assignmentStatus:'REJECTED'},cached,'crew').coordinates,null);
 assert.equal(p.crewTaskWithCachedLocation(task,cached,'other').coordinates,null);
});

test('technical disclosure starts hidden and exposes exact selectable values only on request',()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs');
 const id='a04d9ca8-2464-4c0b-829a-79994154bd10';
 const s=screen('src/components/crew/CrewTechnicalDetails.tsx',{exportName:'CrewTechnicalDetails',props:{rows:[['Mã nhiệm vụ',id],['Chế độ','Sửa chữa nhanh có điều kiện']]}});
 const texts=()=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join(''));
 const toggle=()=>s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityRole==='button');
 s.render();assert.ok(!texts().includes(id));assert.ok(!texts().includes('a04d9ca8…bd10'));
 assert.ok(!texts().includes('Sửa chữa nhanh có điều kiện'));assert.equal(toggle().props.accessibilityState.expanded,false);
 toggle().props.onPress();s.render();assert.ok(texts().includes(id));
 assert.ok(s.nodes().find(n=>n.type==='Text'&&n.props.children.includes(id)).props.selectable);
 assert.equal(toggle().props.accessibilityState.expanded,true);
 toggle().props.onPress();s.render();assert.ok(!texts().includes(id));s.unmount();
});

test('inbox reads cached coordinates from the current session/environment without copying authority or fetching detail',()=>{
 const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
 const parsed=ts.createSourceFile('tasks.tsx',fs.readFileSync('app/(crew)/tasks.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const code=['crewReadError','matchesCrewR4Filters','useCrewInbox'].map(name=>parsed.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText().replace(/^export /,'')).join('\n');
 let identity={enabled:true,scope:'session-A',user:{id:'crew'}},environment='https://a.example.test';
 const cache=new Map(),keys=[];
 cache.set(JSON.stringify(['crew-task','session-A',environment,'project','task',false]),cached);
 const context={...harness().load('src/utils/crew-task-location.ts'),
  useQueryClient:()=>({getQueryData:key=>{keys.push(key);return cache.get(JSON.stringify(key));}}),
  apiClient:{get defaults(){return {baseURL:environment};}},useCrewIdentity:()=>identity,
  crewInboxOptions:()=>({enabled:true,queryKey:['crew-inbox',identity.scope]}),
  useInfiniteQuery:()=>({data:{pages:[{source:'r4',items:[{...task,taskId:task.id,state:'ACCEPTED'}]}]},refetch(){}}),useFocusEffect(){},useCallback:f=>f,
  crewLocalReadUnavailable:()=>false,isCrewAssignmentEnded:()=>false,isCrewResourceId:()=>true,crewTaskFromR4Summary:t=>({...t,id:t.taskId,status:t.state})};
 const read=vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';useCrewInbox',context);
 const shown=read().tasks[0];assert.deepEqual(shown.coordinates,cached.coordinates);assert.equal(shown.detail,undefined);
 assert.equal(shown.etag,undefined);assert.equal(task.coordinates,null);
 assert.ok(keys.every(key=>key[1]==='session-A'&&key[2]===environment));
 identity={...identity,scope:'session-B'};assert.equal(read().tasks[0].coordinates,null);
 identity={...identity,scope:'session-A'};environment='https://b.example.test';assert.equal(read().tasks[0].coordinates,null);
});


test('DATA-01 references support legacy detail, reject invalid positions and keep colocated sources distinct', () => {
  const location = harness().load('src/utils/crew-task-location.ts');
  const version = 'a'.repeat(64);
  const report = { sourceKind: 'REPORT', sourceId: 'report-fixture', evidenceId: 'evidence-fixture', fileId: null,
    source: 'CAPTURE', positionMeaning: 'PHOTO_CAPTURE_REFERENCE', latitude: 10.5, longitude: 106.5, accuracyMeters: 12 };
  const drone = { ...report, sourceKind: 'AI_DETECTION', sourceId: 'drone-fixture', positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION', accuracyMeters: null };
  const official = { latitude: 10, longitude: 106 };
  for (const legacy of [undefined, null, { version, items: [] }]) {
    assert.equal(location.crewLocationReferences(legacy).items.length, 0);
    assert.equal(location.crewTaskLocationMarkers(official, legacy)[0].type, 'defect');
    assert.equal(location.crewTaskLocationMarkers(null, legacy).length, 0);
  }
  const references = { version, items: [report, drone, { ...report, latitude: 91 }, { ...report, longitude: '106' }, { ...report, sourceId: '' }, null],
    hasMore: true, unavailableReason: 'location_source_unavailable' };
  const parsed = location.crewLocationReferences(references);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.hasMore, true);
  assert.match(parsed.notice, /chưa đọc được/);
  assert.equal(parsed.items[0].evidenceId, undefined);
  const markers = location.crewTaskLocationMarkers(null, references);
  assert.equal(markers[0].type, 'survey');
  assert.notEqual(markers[0].id, markers[1].id);
  assert.deepEqual(markers[0].coordinate, markers[1].coordinate);
  assert.match(markers[0].subtitle, /±12 m/);
  assert.match(markers[1].subtitle, /chưa xác minh điểm hư hỏng/);
  assert.doesNotMatch(markers[1].subtitle, /Sai số/);
  assert.equal(location.crewTaskLocationMarkers(official, references).length, 3);
  assert.equal(location.crewTaskLocationMarkers(null, { ...references, version: 'invalid' }).length, 0);
});


test('Multiple GPS references of the same source have distinct map and direction labels', () => {
  const { crewTaskLocationMarkers, crewLocationReferences } = harness().load('src/utils/crew-task-location.ts');
  const report = { sourceKind: 'REPORT', sourceId: 'report', positionMeaning: 'PHOTO_CAPTURE_REFERENCE',
    latitude: 10.5, longitude: 106.5, accuracyMeters: 47.739 };
  const refs = { version: 'a'.repeat(64), items: [report, { ...report, accuracyMeters: 15 }] };
  const markers = crewTaskLocationMarkers(null, refs);
  assert.equal(markers[0].title, 'Ảnh Reporter 1');
  assert.equal(markers[1].title, 'Ảnh Reporter 2');
  assert.notEqual(markers[0].id, markers[1].id);
  assert.match(markers[0].subtitle, /±48 m/);
  assert.match(markers[1].subtitle, /±15 m/);
  assert.equal(crewLocationReferences(refs).items[0].accuracyMeters, 47.739);
});

test('Crew map distinguishes the defect target, reference GPS and missing location', async () => {
  const {screen} = require('./helpers/roadfe-screen.cjs');
  const report = {sourceKind:'REPORT', sourceId:'photo', positionMeaning:'PHOTO_CAPTURE_REFERENCE', latitude:10.5, longitude:106.5};
  const drone = {...report, sourceKind:'AI_DETECTION', sourceId:'flight', positionMeaning:'DRONE_REFERENCE_NOT_GROUND_LOCATION'};
  const references = {version:'a'.repeat(64), items:[report, drone]};
  const target = {latitude:10, longitude:106};
  for (const [defectTarget, locationReferences, heading] of [
    [target, references, 'Vị trí hư hỏng'],
    [null, references, '2 điểm GPS tham khảo'],
    [null, null, 'Chưa có dữ liệu vị trí'],
  ]) {
    const s = screen('src/components/crew/CrewTaskMap.tsx', {exportName:'CrewTaskMap', props:{projectId:'project', taskId:'task'}, modules:{
      '../../api/crewSafetyWorkflow':{
        currentQueueIdentity:() => ({actor:'crew'}), crewReadGuard() {},
        readAssignedFieldFacts:async () => ({defectTarget, locationReferences, assignmentId:'assignment', etag:'tag'}),
      },
      '../../offline/upload-queue':{sameQueueIdentity:() => true},
      '../map/RoadGuardMapLibre':{RoadGuardMapLibre:'RoadGuardMapLibre'},
      './CrewLocationDirections':{CrewLocationDirections:'CrewLocationDirections'},
      'react-native':{StyleSheet:{create:value => value}, useWindowDimensions:() => ({width:411, height:800, fontScale:1}), Text:'Text', View:'View'},
    }});
    s.render(); await s.flush();
    const texts = s.nodes().filter(n => n.type === 'Text').flatMap(n => n.props.children);
    assert.ok(texts.includes(heading), `Expected map heading: ${heading}`);
    assert.equal(texts.some(text => String(text).includes('đối chiếu vị trí hư hỏng tại hiện trường')), !defectTarget && !!locationReferences);
    const directions = s.nodes().find(n => n.type === 'CrewLocationDirections');
    assert.deepEqual(directions.props.target, defectTarget);
    assert.equal(directions.props.references, locationReferences);
    if (!defectTarget && locationReferences) {
      const markers = s.nodes().find(n => n.type === 'RoadGuardMapLibre').props.markers;
      assert.ok(markers.every(marker => marker.type === 'survey'));
      assert.match(markers[0].subtitle, /GPS ghi nhận từ ảnh/);
      assert.match(markers[1].subtitle, /Tham chiếu Drone/);
    }
    s.unmount();
  }
});

test('CrewTaskMap collapses and re-expands its GPS sheet while updating map controlsBottomOffset', async () => {
  const {screen} = require('./helpers/roadfe-screen.cjs');
  const report = {sourceKind:'REPORT', sourceId:'photo', positionMeaning:'PHOTO_CAPTURE_REFERENCE', latitude:10.5, longitude:106.5};
  const references = {version:'a'.repeat(64), items:[report]};
  const s = screen('src/components/crew/CrewTaskMap.tsx', {exportName:'CrewTaskMap', props:{projectId:'project', taskId:'task'}, modules:{
    '../../api/crewSafetyWorkflow':{
      currentQueueIdentity:() => ({actor:'crew'}), crewReadGuard() {},
      readAssignedFieldFacts:async () => ({defectTarget:null, locationReferences:references, assignmentId:'assignment', etag:'tag'}),
    },
    '../../offline/upload-queue':{sameQueueIdentity:() => true},
    '../map/RoadGuardMapLibre':{RoadGuardMapLibre:'RoadGuardMapLibre'},
    './CrewLocationDirections':{CrewLocationDirections:'CrewLocationDirections'},
    'react-native':{StyleSheet:{create:value => value}, useWindowDimensions:() => ({width:411, height:800, fontScale:1}), Text:'Text', View:'View'},
  }});
  s.render(); await s.flush();
  const mapBefore = s.nodes().find(n => n.type === 'RoadGuardMapLibre');
  const toggleBtn = () => s.nodes().find(n => n.props.accessibilityLabel === 'Thu gọn bảng thông tin GPS' || n.props.accessibilityLabel === 'Mở rộng bảng thông tin GPS');
  assert.equal(toggleBtn().props.accessibilityState.expanded, true);
  const expandedOffset = mapBefore.props.controlsBottomOffset;
  assert.ok(expandedOffset > 100);
  toggleBtn().props.onPress(); await s.flush();
  const mapCollapsed = s.nodes().find(n => n.type === 'RoadGuardMapLibre');
  assert.equal(toggleBtn().props.accessibilityState.expanded, false);
  assert.ok(mapCollapsed.props.controlsBottomOffset < expandedOffset);
  toggleBtn().props.onPress(); await s.flush();
  assert.equal(toggleBtn().props.accessibilityState.expanded, true);
  assert.equal(s.nodes().find(n => n.type === 'RoadGuardMapLibre').props.controlsBottomOffset, expandedOffset);
  s.unmount();
});
