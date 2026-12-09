const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');

test('Crew gallery reads the granted content URI and preserves it before the picker grant ends',async()=>{
 const context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'};
 const draft={...context,captures:[],measurements:[]};let options,captured;
 const s=screen('app/(crew)/viewfinder.tsx',{expose:'CrewViewfinderScreenContent',exportName:'CrewViewfinderScreenContent',props:{task:{id:'task',projectId:'project',detail:{mode:'FIELD',purpose:'PreRepair'}}},moduleFactories:{'expo-router':({react})=>({useIsFocused:()=>true,useLocalSearchParams:()=>({}),useFocusEffect:fn=>react.useEffect(fn,[fn]),useRouter:()=>({})})},modules:{
  'expo-status-bar':{StatusBar:'StatusBar'},
  './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:'session'})},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null},
  '../../src/components/ViewFinder':{ViewFinder:'ViewFinder'},
  'expo-document-picker':{getDocumentAsync:async value=>{options=value;return {canceled:false,assets:[{uri:'content://photos/qa',mimeType:'image/png'}]};}},
  '../../src/api/crewFieldDraft':{currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,fieldDraftPending:()=>false,fieldErrorMessage:()=>'',captureFieldPhoto:async(...args)=>{captured=args;return {...draft,captures:[{id:'photo'}]};}},
 }});
 s.render();await s.flush();
 const picker=s.nodes().find(n=>n.type==='ViewFinder').props.leftControl;await picker.props.onPress();await s.flush();
 assert.equal(options.copyToCacheDirectory,false,'Expo Go shared DocumentPicker cache is outside the experience file sandbox');
 assert.equal(captured[1],'content://photos/qa');assert.equal(captured[5],false,'gallery must not invent camera provenance');
 const thumbs=s.nodes().find(n=>n.type==='ViewFinder').props;
 assert.ok(JSON.stringify(thumbs).includes('Đã lưu nháp'));
 const savedText=JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
 assert.match(savedText,/Đã lưu 1 ảnh trên thiết bị/);assert.match(savedText,/1 ảnh chờ đồng bộ/);
 assert.ok(s.nodes().some(n=>n.type==='Button'&&n.props.title==='Quay về hồ sơ hiện trường'));
 s.unmount();
});

test('MeasureOnly camera saves MEASUREMENT even when a stale BEFORE route is supplied',async()=>{
 const context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'};
 const draft={...context,captures:[],measurements:[]};let captured;
 const s=screen('app/(crew)/viewfinder.tsx',{expose:'CrewViewfinderScreenContent',exportName:'CrewViewfinderScreenContent',props:{task:{id:'task',projectId:'project',detail:{mode:'MEASURE_ONLY',purpose:'PreMeasurement'}}},moduleFactories:{'expo-router':({react})=>({useIsFocused:()=>true,useLocalSearchParams:()=>({mode:'BEFORE'}),useFocusEffect:fn=>react.useEffect(fn,[fn]),useRouter:()=>({})})},modules:{
  'expo-status-bar':{StatusBar:'StatusBar'},'./tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:'session'})},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null},'../../src/components/ViewFinder':{ViewFinder:'ViewFinder'},
  'expo-document-picker':{getDocumentAsync:async()=>({canceled:false,assets:[{uri:'content://photos/measure',mimeType:'image/png'}]})},
  '../../src/api/crewFieldDraft':{currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,fieldDraftPending:()=>false,fieldErrorMessage:()=>'',captureFieldPhoto:async(...args)=>{captured=args;return {...draft,captures:[{id:'measure-photo',purpose:'MEASUREMENT'}]};}},
 }});
 s.render();await s.flush();await s.nodes().find(n=>n.type==='ViewFinder').props.leftControl.props.onPress();await s.flush();
 assert.equal(captured[2],'MEASUREMENT');
 const labels=s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join(''));
 assert.ok(labels.includes('Đo'));assert.ok(!labels.includes('Trước'));assert.ok(!labels.includes('Sau'));
 const hud=JSON.stringify(s.nodes().find(n=>n.type==='ViewFinder').props.hudItems);
 assert.ok(hud.includes('Ảnh đo kiểm'),'measurement HUD must identify measurement evidence');
 assert.ok(!hud.includes('TRƯỚC'),'measurement HUD must not label evidence as before-repair');
 assert.ok(hud.includes('"name":"check"'),'saved measurement evidence must mark its own readiness');
 s.unmount();
});
