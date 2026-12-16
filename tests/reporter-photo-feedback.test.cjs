const {capturePhoto}=require('./helpers/roadfe-screen.cjs');
const {validCaptureGpsMock}=require('./helpers/reporter-capture-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const flatten=s=>Array.isArray(s)?Object.assign({},...s.filter(Boolean).map(flatten)):s??{};

function photoScreen(file, options) {
 return screen(file,{...options,moduleFactories:{'react-native':({modules})=>({...modules['react-native'],
  AccessibilityInfo:{isReduceMotionEnabled:async()=>true,addEventListener:()=>({remove(){}})},
  Animated:{View:'AnimatedView',Value:class{constructor(value){this.value=value;}setValue(value){this.value=value;}stopAnimation(){}},timing:()=>({start(){},stop(){}})}
 })}});
}

test('photo verification keeps the image visible with a compact green badge',()=>{
 const s=photoScreen('src/components/reporter/PhotoUploadStatus.tsx',{exportName:'PhotoUploadStatus',props:{item:{mediaState:'VERIFIED'},index:0}});s.render();
 const root=s.nodes().find(n=>n.props.testID==='photo-state-0');
 assert.equal(flatten(root.props.style).backgroundColor,'transparent');
 assert.equal(s.nodes().find(n=>n.props.name==='check-circle').props.color,'#2F9E44');s.unmount();
});

test('photo status link has breathing room and a trailing chevron',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.h.login();s.render();await s.flush();
 const link=s.nodes().find(n=>n.props.testID==='open-photo-status');
 assert.equal(flatten(link.props.style).marginTop,8);
 assert.ok(link.props.children.some(n=>n?.props?.name==='chevron-right'));
 const label=link.props.children.find(n=>n?.type==='Text');assert.equal(flatten(label.props.style).flex,1);s.unmount();
});

test('submitting hides the status link until the operation settles',async()=>{
 const gate=deferred();
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock(),pick:async()=>({canceled:false,assets:[{uri:'content://qa/image.jpg',name:'image.jpg',mimeType:'image/jpeg'}]})});
 s.h.login();s.render();await s.flush();await s.tap('add-photo');await s.flush();await capturePhoto(s);await s.flush();s.input('Mô tả hiện trạng','QA nứt tấm bê tông');
 s.reporter.useReporterStore.getState().submitPendingDraft=()=>gate.promise;
 const pending=s.press('Gửi phản ánh');await s.flush();
 assert.ok(!s.nodes().some(n=>n.props.testID==='open-photo-status'));
 assert.equal(flatten(s.nodes().find(n=>n.props.pointerEvents==='none'&&Array.isArray(n.props.style)&&flatten(n.props.style).opacity===0.45).props.style).opacity,0.45);
 gate.reject(new Error('fixture stopped'));await pending;await s.flush();
 assert.ok(s.nodes().some(n=>n.props.testID==='open-photo-status'));s.unmount();
});
test('Reporter keyboard hides only navigation and restores it without unmounting Stack',async()=>{
 const listeners=new Map();let removed=0;
 const s=screen('app/(reporter)/_layout.tsx',{moduleFactories:{'react-native':({modules})=>({...modules['react-native'],Keyboard:{isVisible:()=>false,addListener:(event,fn)=>{listeners.set(event,fn);return{remove(){removed++;}};}}})},modules:{'expo-router':{Stack:'Stack',usePathname:()=>'/report',useRouter:()=>({push(){}})},'../../src/components/BottomNav':{BottomNav:'BottomNav'}}});
 s.render();assert.ok(s.nodes().some(n=>n.type==='BottomNav'));
 const root=s.nodes().find(n=>n.props.onLayout&&n.type==='View');
 root.props.onLayout({nativeEvent:{layout:{width:412,height:868}}});await s.flush();
 root.props.onLayout({nativeEvent:{layout:{width:412,height:520}}});await s.flush();
 assert.equal(s.nodes().find(n=>n.props.testID==='reporter-navigation-dock').props.style[1].height,868,'native resize must clip the dock before any keyboard JS event');
 root.props.onLayout({nativeEvent:{layout:{width:868,height:412}}});await s.flush();
 assert.equal(s.nodes().find(n=>n.props.testID==='reporter-navigation-dock').props.style[1].height,412,'rotation establishes a new viewport');
 listeners.get('keyboardDidShow')();await s.flush();assert.ok(!s.nodes().some(n=>n.type==='BottomNav'));assert.ok(s.nodes().some(n=>n.type==='Stack'));
 listeners.get('keyboardDidHide')();await s.flush();assert.ok(s.nodes().some(n=>n.type==='BottomNav'));s.unmount();assert.equal(removed,2);
});
for(const [state,label,busy,verified] of [['LOCAL_READY','Chờ tải',false,false],['SESSION_CREATED','Đang tải',true,false],['UPLOADING','Đang tải',true,false],['COMPLETE_REQUESTED','Đang kiểm tra',true,false],['VERIFYING','Đang kiểm tra',true,false],['VERIFIED','Đã xác minh',false,true],['FAILED','Cần kiểm tra',false,false]])test('Photo overlay '+state+' shows honest compact feedback',()=>{
 const item={mediaState:state,sizeBytes:100,partSizeBytes:50,partETags:{'1':'etag'},cancelState:null};
 const s=photoScreen('src/components/reporter/PhotoUploadStatus.tsx',{exportName:'PhotoUploadStatus',props:{item,index:0}});s.render();
 const root=s.nodes().find(n=>n.props.testID==='photo-state-0');assert.match(root.props.accessibilityLabel,new RegExp(label));assert.equal(root.props.accessibilityState.busy,busy);
 assert.equal(s.nodes().some(n=>n.type==='ActivityIndicator'),busy&&state==='SESSION_CREATED');
 assert.equal(s.nodes().some(n=>n.props.name==='check-circle'),verified);
 if(state==='COMPLETE_REQUESTED'||state==='VERIFYING'){assert.equal(s.nodes().find(n=>n.props.accessibilityRole==='progressbar').props.accessibilityValue.now,100);assert.ok(!s.nodes().some(n=>n.props.name==='check-circle'));}
 if(state==='UPLOADING'){const bar=s.nodes().find(n=>n.props.accessibilityRole==='progressbar');assert.equal(bar.props.accessibilityValue.now,50);}
 s.unmount();
});
test('100 percent bytes and cancellation never show verification success',()=>{
 for(const item of [{mediaState:'UPLOADING',sizeBytes:100,partSizeBytes:50,partETags:{'1':'a','2':'b'}},{mediaState:'VERIFIED',cancelState:'UNKNOWN'}]){
 const s=photoScreen('src/components/reporter/PhotoUploadStatus.tsx',{exportName:'PhotoUploadStatus',props:{item,index:1}});s.render();assert.ok(!s.nodes().some(n=>n.props.name==='check-circle'));s.unmount();
 }
});


const locationSection = s => s.nodes().find(n => n.props.testID === 'reporter-location-section');
const locationProps = s => locationSection(s).props.children[1].props;

test('Reporter map uses primary shutter GPS and clears it when only a secondary remains',async()=>{
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock()});
 s.h.login();s.render();await s.flush();
 assert.equal(locationProps(s).coords, null);
 await s.tap('add-photo');await s.flush();
 assert.equal(locationProps(s).coords, null, 'preview GPS cannot place the pin before capture');
 await capturePhoto(s, 'file://cache/primary.jpg');await s.flush();
 const primary = s.reporter.useReporterStore.getState().pendingDraft.photos[0];
 assert.equal(primary.locationSource, 'CAPTURE');
 assert.deepEqual(locationProps(s).coords, primary.photoLocation);
 await s.tap('add-photo');await s.flush();
 await capturePhoto(s, 'file://cache/secondary.jpg');await s.flush();
 assert.deepEqual(locationProps(s).coords, primary.photoLocation);
 await s.tap('remove-photo-0');await s.flush();
 assert.equal(locationProps(s).coords, null);
 assert.equal(locationProps(s).capture.hasPrimaryPhoto, false);
 assert.equal(s.reporter.useReporterStore.getState().pendingDraft.photos[0].captureRole, 'SECONDARY');
 assert.ok(s.nodes().some(n => n.props.children?.[0] === 'Chụp ảnh chính'));
 assert.equal(s.h.calls.length,0);s.unmount();
});

test('Reporter denied GPS does not invent a coordinate',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.h.login();s.render();await s.flush();
 await s.tap('add-photo');await s.flush();await capturePhoto(s);await s.flush();
 assert.equal(locationProps(s).capture.hasPrimaryPhoto, true);
 assert.equal(locationProps(s).coords, null);
 assert.equal(s.h.calls.length,0);s.unmount();
});

test('Reporter capture map renders distinct GPS states and leaves controls below the real pin', () => {
 const cases = [
  { hasPrimaryPhoto: false, coords: null, title: 'Chưa có tọa độ GPS', copy: 'Chụp ảnh chính', visible: false },
  { hasPrimaryPhoto: true, coords: null, title: 'GPS chưa đạt', copy: 'chưa có tọa độ GPS', visible: false },
  { hasPrimaryPhoto: true, coords: { latitude: 10.7, longitude: 106.5, accuracyMeters: 85 }, title: 'GPS chưa đạt', copy: 'vượt mức 60 m', visible: true },
  { hasPrimaryPhoto: true, coords: { latitude: 10.7, longitude: 106.5, accuracyMeters: 60 }, title: 'GPS đạt', copy: '60 m', visible: true },
 ];
 for (const { hasPrimaryPhoto, coords, title, copy, visible } of cases) {
  const s = screen('src/components/reporter/ReporterLocationMap.ts', {
   exportName: 'ReporterLocationMap', props: { coords, capture: { hasPrimaryPhoto, readOnly: false } },
   modules: { '../map/RoadGuardMapLibre': { RoadGuardMapLibre: 'Map' } },
  });
  s.render();
  assert.equal(s.nodes().find(n => n.props.testID === 'reporter-map-accuracy-status').props.children[0], title);
  assert.ok(s.nodes().some(n => n.props.children?.some?.(child => typeof child === 'string' && child.includes(copy))));
  const map = s.nodes().find(n => n.type === 'Map');
  assert.equal(Boolean(map), visible);
  if (map) {
   assert.equal(map.props.controlsPlacement, 'below');
   assert.equal(map.props.markers[0].coordinate.join(','), `${coords.longitude},${coords.latitude}`);
  }
  s.unmount();
 }
});

test('Reporter detail map keeps saved evidence read-only and fits the controls under the viewport', () => {
 const coords = { latitude: 10.7, longitude: 106.5, accuracyMeters: 85 };
 const s = screen('src/components/reporter/ReporterLocationMap.ts', {
  exportName: 'ReporterLocationMap', props: { coords, height: 180 },
  modules: { '../map/RoadGuardMapLibre': { RoadGuardMapLibre: 'Map' } },
 });
 s.render();
 const map = s.nodes().find(n => n.type === 'Map');
 assert.equal(map.props.controlsPlacement, 'below');
 assert.equal(map.props.style.height, 180);
 assert.equal(map.props.fitPadding.left, map.props.fitPadding.right);
 assert.equal(map.props.markers[0].coordinate.join(','), '106.5,10.7');
 const status = s.nodes().find(n => n.props.testID === 'reporter-map-accuracy-status').props.children[0];
 assert.match(status, /85 m.*vượt ngưỡng 60 m/);
 assert.doesNotMatch(status, /chụp lại/i);
 s.unmount();
});


test('Reporter focus hides tabs before delayed keyboardDidShow and supports reopening a focused input',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.h.login();s.render();await s.flush();
 const keyboard=s.h.load('src/components/reporter/keyboardVisibility.ts').useReporterKeyboard;
 const input=s.nodes().find(n=>n.type==='InputField');input.props.onPressIn();assert.equal(keyboard.getState().opening,true);input.props.onFocus();assert.equal(keyboard.getState().opening,true);
 keyboard.getState().setOpening(false);
 s.nodes().find(n=>n.props.testID==='description-section').props.onTouchStart();assert.equal(keyboard.getState().opening,true);
 input.props.onBlur();assert.equal(keyboard.getState().opening,false);s.unmount();
});
