const {seedLegacyDraft}=require('./helpers/roadfe-screen.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,harness,deferred}=require('./helpers/roadfe-screen.cjs');
const {mediaRuntime,jpeg}=require('./helpers/reporter-media.cjs');
const {voluntarySupplementReads}=require('./helpers/reporter-capture-fixture.cjs');
const {photo}=require('./helpers/photo-exif.cjs');
const fix={latitude:10.5,longitude:106.25,accuracyMeters:5};
test('gallery keeps original EXIF, missing metadata stays null; camera keeps its own fix',async()=>{
 const r=mediaRuntime(),m=r.load(),source={uri:'file://a.jpg',fileName:'a.jpg',capturedAt:'2026-11-23T00:00:00Z'};
 r.files.set(source.uri,photo());const saved=await m.preserveReporterPhoto(source,()=>true);
 assert.deepEqual(saved.photoLocation,{...fix,accuracyMeters:null});assert.equal(saved.locationSource,'EXIF');
 r.files.set(source.uri,jpeg);const missing=await m.preserveReporterPhoto(source,()=>true);
 assert.equal(missing.photoLocation,null);assert.equal(missing.locationSource,'UNKNOWN');
 const captured=await m.preserveReporterPhoto({...source,photoLocation:fix,locationSource:'CAPTURE'},()=>true);
 assert.deepEqual(captured.photoLocation,fix);assert.equal(captured.locationSource,'CAPTURE');
});
for(const withFix of [false,true])test('supplement shutter uses only its pre-shutter GPS: '+withFix,async()=>{
 const d=deferred();let sendFix,removed=0,captures=0;
 const s=screen('app/(reporter)/report-supplement.tsx',{
  api:voluntarySupplementReads('fixture-report'),
  gps:{Accuracy:{High:4},getForegroundPermissionsAsync:async()=>({status:'granted'}),watchPositionAsync:async(_,fn)=>{sendFix=fn;return {remove(){removed++;}};}},
 });
 s.h.login();s.render();await s.flush();s.input('Nội dung bổ sung','GPS test');await s.tap('add-photo');await s.flush();
 if(withFix)sendFix({timestamp:Date.now(),coords:{...fix,accuracy:5}});
 const camera=s.nodes().find(n=>n.type==='CameraView');camera.props.ref.current={takePictureAsync:()=>{captures++;return d.promise;}};camera.props.onCameraReady();s.render();
 s.tap('camera-shutter');s.tap('camera-shutter');assert.equal(captures,1);
 sendFix({timestamp:Date.now(),coords:{...fix,latitude:11,accuracy:2}});
 d.resolve({uri:'file://camera.jpg'});await s.flush();assert.equal(removed,1);
 let draft;s.reporter.useReporterStore.getState().submitPendingDraft=async()=>{draft=s.reporter.useReporterStore.getState().pendingDraft;throw {code:'ERR_NETWORK'};};
 await s.press('Gửi bổ sung');await s.flush();const actual=draft.photos[0].photoLocation;
 assert.deepEqual(actual&&{...actual},withFix?fix:null);assert.equal(draft.photos[0].locationSource,withFix?'CAPTURE':'UNKNOWN');
 s.unmount();
});
test('Reporter background and blur release preview GPS and foreground creates a new watch',async()=>{
 let removed=0,watches=0;const s=screen('app/(reporter)/report.tsx',{gps:{Accuracy:{High:4},getForegroundPermissionsAsync:async()=>({status:'granted'}),watchPositionAsync:async()=>{watches++;return {remove(){removed++;}};}}});
 s.h.login();s.render();await s.flush();await s.tap('add-photo');await s.flush();assert.equal(watches,1);
 s.appState('background');assert.equal(removed,1);s.appState('active');await s.flush();assert.equal(watches,2);
 s.blur();assert.equal(removed,2);s.unmount();assert.equal(removed,2);
});
for(const [source,location,allowed] of [['UNKNOWN',null,false],['EXIF',fix,false],['CAPTURE',fix,true]])test(`enqueue enforces R4 CAPTURE pin and uses per-photo GPS instead of shared coordinates: ${source}`,async()=>{
 const h=harness();h.login();const st=h.load('src/store/reporter.ts').useReporterStore.getState();let input;
 h.load('src/store/uploads.ts').useUploadsStore.getState().enqueuePhoto=async value=>{input=value;throw {code:'fixture_stop'};};
 await seedLegacyDraft(h,{description:'test',coords:{latitude:1,longitude:2,accuracyMeters:9},photos:[{uri:'file://a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-11-23T00:00:00Z',photoLocation:location,locationSource:source}],submitRequested:true});
 if(allowed){
  await assert.rejects(st.submitPendingDraft(),e=>e?.code==='fixture_stop');assert.ok(input);
  assert.equal(input.latitude,location.latitude);assert.equal(input.longitude,location.longitude);assert.equal(input.locationSource,'CAPTURE');
 }else{
  await assert.rejects(st.submitPendingDraft(),e=>e?.code==='reporter_capture_invalid');
  assert.equal(input,undefined,'invalid EXIF/UNKNOWN primary photo must be blocked before enqueuePhoto');
 }
});
test('GPS permission denial/session change never starts native watch',async()=>{
 let watches=0,current=true;const d=deferred();
 const h=harness({modules:{'expo-location':{Accuracy:{High:4},getForegroundPermissionsAsync:()=>d.promise,watchPositionAsync:async()=>{watches++;}}}});
 const stop=h.load('src/api/photoLocation.ts').watchPhotoLocation(()=>assert.fail('stale scope'),()=>current);current=false;d.resolve({status:'granted'});await new Promise(r=>setImmediate(r));stop();assert.equal(watches,0);
 const denied=harness({modules:{'expo-location':{getForegroundPermissionsAsync:async()=>({status:'denied'}),requestForegroundPermissionsAsync:async()=>({status:'denied'}),watchPositionAsync:async()=>{watches++;}}}});
 const fixes=[];const dispose=denied.load('src/api/photoLocation.ts').watchPhotoLocation(value=>fixes.push(value),()=>true);
 await new Promise(r=>setImmediate(r));assert.deepEqual(fixes,[null]);dispose();assert.equal(watches,0);
});
