const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,deps={}) {
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,
    {module,exports:module.exports,require:name=>deps[name]??(name==='../../utils/gpsAccuracy'?load('src/utils/gpsAccuracy.ts'):{}),setTimeout,clearTimeout});
  return module.exports;
}
const tokens={colors:{},spacing:{},radius:{},typography:{},warmColors:{},warmTypography:{}};
const {harness}=require('./helpers/roadfe-screen.cjs');
const gps=port=>harness({modules:{'expo-location':{Accuracy:{High:4},getForegroundPermissionsAsync:async()=>({status:'granted'}),...port}}}).load('src/api/photoLocation.ts');
const tick=()=>new Promise(done=>setImmediate(done));

test('shutter accepts only fixes from the previous five seconds',()=>{
  const {locationAtShutter}=gps({});
  const fix={timestamp:10000,latitude:10,longitude:106,accuracyMeters:5};
  assert.equal(locationAtShutter(fix,10000),fix);
  assert.equal(locationAtShutter(fix,15000),fix);
  assert.equal(locationAtShutter(fix,15001),null);
  assert.equal(locationAtShutter(fix,9999),null);
});
test('preview rejects cached, future and invalid fixes, preserves raw accuracy and releases on stop',async()=>{
  let update,removed=0;
  const fixes=[];
  const stop=gps({watchPositionAsync:async(_,callback)=>{update=callback;return {remove(){removed++;}};}})
    .watchPhotoLocation(fix=>fixes.push(fix),()=>true);
  await tick();
  const timestamp=Date.now();
  for(const reading of [
    {timestamp:timestamp-60000,latitude:10}, {timestamp:timestamp+60000,latitude:10}, {timestamp,latitude:91}, {timestamp:NaN,latitude:10},
  ])update({timestamp:reading.timestamp,coords:{latitude:reading.latitude,longitude:106,accuracy:5}});
  assert.deepEqual(fixes,[]);
  update({timestamp,coords:{latitude:10,longitude:106,accuracy:9.00538441589668}});
  assert.equal(fixes[0].accuracyMeters,9.00538441589668);
  stop();stop();assert.equal(removed,1);
  update({timestamp:Date.now(),coords:{latitude:11,longitude:106,accuracy:2}});
  assert.equal(fixes.length,1);
});
test('a subscription created after teardown is immediately removed',async()=>{
  let create,removed=0;
  const stop=gps({watchPositionAsync:()=>new Promise(done=>{create=done;})})
    .watchPhotoLocation(()=>assert.fail('closed preview'),()=>true);
  await tick();stop();create({remove(){removed++;}});
  await tick();assert.equal(removed,1);
});
test('Crew preview avoids the Android settings dialog and skips a disabled provider',async()=>{
  let result,options,reads=0;
  const port={hasServicesEnabledAsync:async()=>false,watchPositionAsync:async opts=>{reads++;options=opts;return {remove(){}};}};
  const off=gps(port).watchPhotoLocation(fix=>{result=fix;},()=>true,{mayShowUserSettingsDialog:false});
  await tick();assert.equal(result,null);assert.equal(reads,0);off();
  const on=gps({...port,hasServicesEnabledAsync:async()=>true}).watchPhotoLocation(()=>{},()=>true,{mayShowUserSettingsDialog:false});
  await tick();assert.equal(reads,1);assert.equal(options.mayShowUserSettingsDialog,false);on();
});
function info(){return load('src/components/crew/CrewPhotoInfo.tsx',{'react-native':{StyleSheet:{create:x=>x}},'../../design-tokens':tokens});}
test('photo info uses exact stored per-photo GPS, including zero, and never task coordinates',()=>{
  const rows=info().photoInfoRows({coordinates:{latitude:0,longitude:106.123456,accuracyMeters:5},capturedAt:'2026-11-23T01:00:00Z',localMetadata:true});
  assert.equal(rows[0].value,'0.000000');assert.equal(rows[1].value,'106.123456');assert.equal(rows[2].value,'Khoảng 5 m');
  assert.ok(!rows[3].value.includes('Chưa có'));
});
test('photo info handles old drafts, imported photos and server-only evidence without fabricating GPS/time',()=>{
  for(const input of [{localMetadata:true},{localMetadata:false},{localMetadata:true,coordinates:null,capturedAt:null},{localMetadata:true,coordinates:{latitude:NaN,longitude:106,accuracyMeters:-1},capturedAt:'invalid'}]) {
    const rows=info().photoInfoRows(input);
    assert.equal(rows[0].value,'Chưa có GPS của ảnh');assert.equal(rows[1].value,'Chưa có GPS của ảnh');
    assert.equal(rows[2].value,'Chưa có thông tin');assert.equal(rows[3].value,'Chưa có thông tin');
    if(!input.localMetadata)assert.match(rows[4].value,/Máy chủ chưa trả/);
  }
});

for (const triggerVariant of ['default','inline']) for (const reduced of [false,true]) test(`photo information ${triggerVariant} stays in a dismissible dialog with reduced motion ${reduced}`,()=>{
  let opened=false;
  const react={createElement:(type,props,...children)=>({type,props:{...props,children}}),useState:()=>[opened,value=>{opened=value;}]};
  const m=load('src/components/crew/CrewPhotoInfo.tsx',{
    react:{...react,default:react},'react-native':{useWindowDimensions:()=>({width:390,height:844,fontScale:1}),Modal:'Modal',Pressable:'Pressable',View:'View',Text:'Text',ScrollView:'ScrollView',StyleSheet:{create:x=>x,absoluteFillObject:{}}},
    './CrewMotion':{CrewPressable:'Pressable',useCrewReducedMotion:()=>reduced},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,bottom:24,left:0,right:0})},
    '../Button':{Button:'Button'},'../../design-tokens':tokens,
  });
  function nodes(node){return !node?[]:Array.isArray(node)?node.flatMap(nodes):[node,...nodes(node.props?.children)];}
  const render=()=>nodes(m.CrewPhotoInfo({label:'Ảnh 1',localMetadata:true,coordinates:null,triggerVariant}));
  let tree=render();assert.equal(tree.find(n=>n.type==='Modal').props.visible,false);
  const trigger=tree.find(n=>n.type==='Pressable');assert.equal(trigger.props.accessibilityRole,'button');
  const modal=()=>render().find(n=>n.type==='Modal');
  trigger.props.onPress();tree=render();assert.equal(modal().props.visible,true);
  assert.equal(modal().props.transparent,true);
  assert.equal(modal().props.animationType,reduced?'none':'fade');
  for(const close of [()=>modal().props.onRequestClose(),
    ()=>render().find(n=>n.props?.accessibilityLabel==='Đóng thông tin ảnh').props.onPress(),
    ()=>render().find(n=>n.props?.testID==='crew-photo-info-backdrop').props.onPress(),
    ()=>render().find(n=>n.type==='Button').props.onPress()]) {
    trigger.props.onPress();assert.equal(modal().props.visible,true);close();assert.equal(modal().props.visible,false);
  }
  assert.ok(tree.some(n=>n.props?.accessibilityViewIsModal));
  assert.ok(tree.some(n=>n.type==='ScrollView'),'long text remains scrollable inside the dialog');
});

test('capture persistence keeps the shutter timestamp and per-photo fix; gallery does not inherit either',async()=>{
  const source=fs.readFileSync('src/api/crewFieldDraft.ts','utf8');
  const ast=ts.createSourceFile('draft.ts',source,ts.ScriptTarget.Latest,true);
  const fn=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='captureFieldPhoto');
  const module={exports:{}},saved=[];let reads=0,validations=0;
  class Directory {create(){}}
  class File {constructor(dir,name){this.uri='file://'+name;}write(bytes){this.bytes=bytes;}bytesSync(){return this.bytes;}move(){}}
  const runtime={uuid:()=>String(saved.length),bytes:async()=>new Uint8Array([255,216,255,1]),hash:async()=> 'a'.repeat(64)};
  vm.runInNewContext(ts.transpileModule(ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='sameContext').getText(ast)+'\n'+fn.getText(ast),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{
    module,exports:module.exports,Directory,File,Paths:{document:'local'},Uint8Array,
    readPhotoGps:load('src/utils/photoGps.ts').readPhotoGps,
    localFieldStartAllowsCapture:()=>false,exclusive:async(c,run)=>run(),openFieldRuntime:async()=>runtime,loadFieldDraft:async()=>({captures:[]}),
    guarded:async(c,r,run)=>run(),crew:{getFieldInspectionTaskDetailReal:async()=>{reads++;return {data:{},etag:'real'};},validateCrewTaskDetail(){validations++;},fieldCapabilityBlock:()=>null},
    persist:async draft=>{saved.push(JSON.parse(JSON.stringify(draft)));},
  });
  const shutter='2026-11-23T01:00:00Z',coords={latitude:10,longitude:106,accuracyMeters:8};
  await module.exports.captureFieldPhoto({},'file://source','BEFORE','image/jpeg',coords,true,false,shutter);
  assert.deepEqual(saved[0].captures[0].coordinates,coords);assert.equal(saved[0].captures[0].capturedAt,shutter);
  assert.equal(saved[0].captures[0].checksum,'a'.repeat(64));assert.equal(saved[0].captures[0].localOnly,true);
  await module.exports.captureFieldPhoto({},'file://gallery','BEFORE','image/jpeg',coords,false,false,shutter);
  assert.equal(saved[1].captures[0].coordinates,null);assert.equal(saved[1].captures[0].capturedAt,null);
  runtime.bytes=async()=>require('./helpers/photo-exif.cjs').photo();
  await module.exports.captureFieldPhoto({},'file://original','BEFORE','image/jpeg',coords,false,false,shutter);
  assert.deepEqual(saved[2].captures[0].coordinates,{latitude:10.5,longitude:106.25,accuracyMeters:null,source:'EXIF'});
  assert.equal(saved[2].captures[0].capturedAt,null);
  const context={actor:'crew',scope:'sid',environment:'docker',projectId:'project',taskId:'task'};
  const snapshot={...context,data:{},etag:'real'},before=reads;
  await module.exports.captureFieldPhoto(context,'file://offline','BEFORE','image/jpeg',coords,true,false,shutter,snapshot);
  assert.equal(reads,before,'local capture must not require HTTP');assert.equal(validations,1);
  assert.deepEqual(saved[3].captures[0].coordinates,coords);assert.equal(saved[3].captures[0].capturedAt,shutter);
  for(const key of ['actor','scope','environment','projectId','taskId']){
    await assert.rejects(module.exports.captureFieldPhoto(context,'file://bad','BEFORE','image/jpeg',coords,true,false,shutter,{...snapshot,[key]:'different'}),/field_session_changed/);
  }
  assert.equal(saved.length,4,'foreign snapshots cannot persist a photo');
});
