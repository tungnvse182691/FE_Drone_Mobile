const {capturePhoto}=require('./helpers/roadfe-screen.cjs');
const {validCaptureGpsMock}=require('./helpers/reporter-capture-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const flatten=s=>Array.isArray(s)?Object.assign({},...s.filter(Boolean).map(flatten)):s??{};

test('MUI10 report counters follow selected photos and validated description length',async()=>{
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock()});s.h.login();s.render();await s.flush();
 const label=id=>s.nodes().find(n=>n.props.testID===id).props.children.flat(Infinity).join('');
 assert.equal(label('reporter-photo-count'),'0/2 ảnh');
 assert.equal(label('reporter-description-count'),'0/1.000 ký tự');
 await s.press('Gửi phản ánh');await s.flush();assert.ok(s.nodes().some(n=>n.props.testID==='reporter-photo-error'));
 await s.tap('add-photo');await s.flush();await capturePhoto(s);await s.flush();assert.equal(label('reporter-photo-count'),'1/2 ảnh');
 assert.ok(!s.nodes().some(n=>n.props.testID==='reporter-photo-error'),'photo feedback clears when the missing primary photo has been captured');
 s.input('Mô tả hiện trạng','  Nứt tấm  ');await s.flush();assert.equal(label('reporter-description-count'),'7/1.000 ký tự');
 await s.tap('remove-photo-0');await s.flush();assert.equal(label('reporter-photo-count'),'0/2 ảnh');
 assert.equal(s.h.calls.length,0);s.unmount();
});

for(const scenario of ['empty','description-only','photo-only','too-long'])test('MUI10 invalid '+scenario+' shows block feedback without submitting',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.h.login();s.render();await s.flush();
 let dispatch=0;s.reporter.useReporterStore.getState().submitPendingDraft=async()=>{dispatch++;return 'unexpected';};
 if(scenario==='photo-only'||scenario==='too-long'){await capturePhoto(s);await s.flush();}
 if(scenario==='description-only')s.input('Mô tả hiện trạng','Nứt tấm');
 if(scenario==='too-long')s.input('Mô tả hiện trạng','a'.repeat(1001));
 await s.press('Gửi phản ánh');await s.flush();
 if(scenario==='empty'||scenario==='description-only')assert.ok(s.nodes().find(n=>n.props.testID==='reporter-photo-error'));
 if(scenario!=='description-only')assert.ok(s.nodes().find(n=>n.type==='InputField').props.error);
 assert.equal(dispatch,0);assert.equal(s.h.calls.length,0);assert.equal(s.nav.length,0);s.unmount();
});

test('Reporter header keeps the logo and uses the compact typography of other screens',()=>{
 const s=screen('src/components/ReporterHeader.tsx',{exportName:'ReporterHeader',props:{title:'Gửi phản ánh'}});s.render();
 assert.ok(s.nodes().some(n=>n.type==='Image'&&n.props.accessibilityLabel==='Logo Bê tông Hoàng Hải'));
 const title=s.nodes().find(n=>n.type==='Text'&&n.props.accessibilityRole==='header');
 const brand=s.nodes().find(n=>n.type==='Text'&&JSON.stringify(n.props.children).includes('BÊ TÔNG HOÀNG HẢI'));
 assert.equal(flatten(title.props.style).fontSize,20);assert.equal(flatten(brand.props.style).fontSize,12);s.unmount();
});

test('photo remove has a small white badge inside the image with a separate 48dp touch target',async()=>{
 const s=screen('app/(reporter)/report.tsx',{pick:async()=>({canceled:false,assets:[{uri:'content://qa/photo.png',name:'photo.png',mimeType:'image/png'}]})});s.render();await s.flush();await capturePhoto(s);await s.flush();
 const button=s.nodes().find(n=>n.props.testID==='remove-photo-0');const target=flatten(button.props.style);
 assert.equal(target.width,48);assert.equal(target.height,48);assert.equal(target.top,0);assert.equal(target.right,0);assert.ok(!target.backgroundColor||target.backgroundColor==='transparent');
 const badge=button.props.children.find(n=>n?.type==='View');assert.ok(badge,'visible badge must be separate from the touch area');
 const style=flatten(badge.props.style);assert.equal(style.width,24);assert.equal(style.height,24);assert.equal(style.backgroundColor,'#FFFFFF');
 await s.tap('remove-photo-0');await s.flush();assert.ok(!s.nodes().some(n=>n.props.testID==='remove-photo-0'));assert.equal(s.h.calls.length,0);s.unmount();
});

test('Reporter camera hides private filename and shows photo count',async()=>{
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock()});s.h.login();s.render();await s.flush();
 await capturePhoto(s,'file://cache/private-uuid-123.jpg');await s.flush();
 const text=s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join(' ');
 assert.doesNotMatch(text,/private-uuid/);assert.match(text,/1\/2/);s.unmount();
});
for(const file of ['uploads'])test(`Reporter ${file} displays an image label instead of the stored technical filename`,async()=>{
 const s=screen(`app/(reporter)/${file}.tsx`);s.h.login();s.render();await s.flush();
 const partition=s.uploads.reporterContext().partition;
 s.uploads.useUploadsStore.setState({hydrated:true,partitionId:partition,items:[{id:'qa',partitionId:partition,mediaState:'VERIFIED',fileId:'f',verifiedVersion:'v',uriLocal:'file://safe.png',fileName:'private-uuid-123.png',sizeBytes:100,partSizeBytes:5242880,partETags:{}}]});s.render();await s.flush();
 const text=s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join(' ');
 assert.doesNotMatch(text,/private-uuid/);assert.match(text,/Ảnh 1/);s.unmount();
});

test('UX01 new camera round cannot choose verified uploads from another capture or session; ledger retained',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.h.login();s.render();await s.flush();
 const partition=s.uploads.reporterContext().partition;
 const row={id:'qa-image',partitionId:partition,mediaState:'VERIFIED',fileId:'f',verifiedVersion:'v',uriLocal:'file://safe.png',fileName:'private-uuid.png'};
 s.uploads.useUploadsStore.setState({items:[row,{...row,id:'other',partitionId:'other-session',uriLocal:'file://other.png'}]});s.render();
 assert.ok(!s.nodes().some(n=>['verified-photo-0','toggle-verified-photos','pick-photo'].includes(n.props.testID)));
 assert.doesNotMatch(JSON.stringify(s.nodes()),/private-uuid|file:\/\/other/);assert.equal(s.uploads.useUploadsStore.getState().items.length,2);assert.equal(s.h.calls.length,0);s.unmount();
});

test('UX03 four navigation labels retain readable case and grow beyond the minimum height',()=>{
 const labels=['Trang chủ','Gửi phản ánh','Phản ánh của tôi','Tài khoản'];
 const s=screen('src/components/BottomNav.tsx',{exportName:'BottomNav',props:{tabs:labels.map((label,i)=>({label,icon:'home',route:'/(reporter)/'+i})),activeRoute:'/(reporter)/0'},modules:{'expo-router':{useRouter:()=>({push(){}})}}});s.render();
 const root=s.nodes()[0],style=flatten(root.props.style);
 assert.equal(style.height,undefined);assert.ok(style.minHeight>=64);
 assert.deepEqual(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children[0]),labels);
 for(const tab of s.nodes().filter(n=>n.type==='Pressable'))assert.ok(flatten(tab.props.style).minHeight>=48);
 s.unmount();
});
test('UX03 Reporter owns the bottom safe area without changing guarded navigation',()=>{
 const s=screen('app/(reporter)/_layout.tsx',{modules:{'expo-router':{Stack:'Stack',usePathname:()=>'/home',useRouter:()=>({push(){}})},'../../src/components/BottomNav':{BottomNav:'BottomNav'},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:24,bottom:27,left:0,right:0})}}});s.render();
 const dock=s.nodes().find(n=>n.props.testID==='reporter-navigation-dock');assert.ok(dock);
 const insetView=dock.props.children.flat(Infinity).find(n=>n.type==='View');assert.ok(insetView);
 assert.equal(flatten(insetView.props.style).paddingBottom,27);
 assert.equal(s.nodes().some(n=>n.type==='SafeAreaView'&&n.props.edges?.includes('bottom')),false,'Android consumes bottom inset once');s.unmount();
});
test('UX01/02 description scrolls into the resized viewport on focus and resize; text survives',async()=>{
 const s=screen('app/(reporter)/report.tsx');s.render();await s.flush();
 const scroll=s.nodes().find(n=>n.type==='ScrollView'),calls=[];assert.ok(scroll.props.ref,'form needs a scroll target for the focused description');scroll.props.ref.current={scrollTo:o=>calls.push(o)};
 s.nodes().find(n=>n.props.testID==='description-section').props.onLayout({nativeEvent:{layout:{y:340}}});
 const field=s.nodes().find(n=>n.type==='InputField'&&n.props.label==='Mô tả hiện trạng');field.props.onFocus();
 s.input('Mô tả hiện trạng','Nứt tấm bê tông');
 s.nodes().find(n=>n.type==='ScrollView').props.onLayout();
 assert.ok(calls.length>=2);assert.ok(calls.every(c=>c.y===324));
 assert.equal(s.nodes().find(n=>n.type==='InputField').props.value,'Nứt tấm bê tông');
 assert.equal(s.nodes().find(n=>n.type==='KeyboardAvoidingView').props.behavior,'height');
 s.unmount();
});
test('UX01 photo remove has a 48dp target and missing GPS is passed to the primary photo status',async()=>{
 const s=screen('app/(reporter)/report.tsx',{pick:async()=>({canceled:false,assets:[{uri:'content://qa/image.jpg',name:'image.jpg',mimeType:'image/jpeg'}]})});s.render();await s.flush();await capturePhoto(s);await s.flush();
 const style=flatten(s.nodes().find(n=>n.props.testID==='remove-photo-0').props.style);assert.ok(style.width>=48&&style.height>=48);
 const location=s.nodes().find(n=>n.props.testID==='reporter-location-section');
 assert.equal(location.props.children[0].props.children[0].props.children[0],'Vị trí ảnh chính');
 assert.equal(location.props.children[1].props.capture.hasPrimaryPhoto,true);
 assert.equal(location.props.children[1].props.coords,null);
 assert.match(JSON.stringify(s.nodes()),/1.000/);
 await s.tap('remove-photo-0');await s.flush();assert.ok(!s.nodes().some(n=>n.props.testID==='remove-photo-0'));assert.equal(s.h.calls.length,0);s.unmount();
});
test('UX05 Login begins at a scroll-safe top and uses a single short credential placeholder',()=>{
 const s=screen('app/(auth)/index.tsx');s.render();const scroll=s.nodes().find(n=>n.type==='ScrollView');assert.notEqual(flatten(scroll.props.contentContainerStyle).justifyContent,'center');
 const field=s.nodes().find(n=>n.type==='InputField'&&n.props.label==='Email hoặc Số điện thoại');assert.equal(field.props.placeholder,'Email hoặc SĐT');s.unmount();
});

test('UX05 credential input disables word correction and uses an email-capable keyboard',()=>{
 const s=screen('app/(auth)/index.tsx');s.render();const field=s.nodes().find(n=>n.type==='InputField'&&n.props.label==='Email hoặc Số điện thoại');assert.equal(field.props.autoCorrect,false);assert.equal(field.props.keyboardType,'email-address');s.unmount();
});

for(const publication of [undefined,{id:'p',report:{id:'r'}}])test('UX04 preview reserves space through download/decode, handles failure and retries '+!!publication,async()=>{
 let response=deferred(),releases=0;
 const download=()=>response.promise;
 const s=screen('app/(reporter)/report-detail.tsx',{expose:'EvidencePreview',exportName:'EvidencePreview',props:{scope:'a/s1',reportId:'r',evidenceId:'e',publication,viewer:{current:null}},api:{downloadReportEvidenceReal:download,downloadPublicationEvidenceReal:download},modules:{'../../src/components/Card':{Card:'Card'}}});
 s.render();assert.equal(s.nodes().some(n=>n.type==='Image'),false);
 s.nodes().find(n=>n.type==='Pressable').props.onPress();await s.flush();
 const frame=s.nodes().find(n=>n.type==='Pressable');assert.ok(frame,'preview needs a stable frame while downloading');
 assert.equal(flatten(frame.props.style).minHeight,120);
 assert.match(JSON.stringify(s.nodes()),/Đang tải ảnh/);
 response.resolve({uri:'file:///private/cache/qa.png',release:()=>releases++});await s.flush();
 assert.match(JSON.stringify(s.nodes()),/Đang tải ảnh/);
 s.nodes().find(n=>n.type==='Image').props.onLoad();await s.flush();assert.doesNotMatch(JSON.stringify(s.nodes()),/Đang tải ảnh/);
 s.nodes().find(n=>n.type==='Image').props.onError();await s.flush();assert.match(JSON.stringify(s.nodes()),/Không tải được/);
 assert.equal(s.nodes().some(n=>n.type==='Image'),false);
 response=deferred();s.nodes().find(n=>n.type==='Pressable').props.onPress();await s.flush();assert.match(JSON.stringify(s.nodes()),/Đang tải ảnh/);assert.equal(releases,1);
 s.blur();response.resolve({uri:'file:///private/cache/late.png',release:()=>releases++});await s.flush();
 assert.equal(s.nodes().some(n=>n.type==='Image'),false);assert.equal(releases,2);s.unmount();
});


test('UX01 pending verification shows one actionable status and never success',async()=>{
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock(),pick:async()=>({canceled:false,assets:[{uri:'content://qa/image.jpg',name:'image.jpg',mimeType:'image/jpeg'}]})});
 s.h.login();s.render();await s.flush();await s.tap('add-photo');await s.flush();await capturePhoto(s);await s.flush();s.input('Mô tả hiện trạng','QA road');
 s.reporter.useReporterStore.getState().submitPendingDraft=async()=>{throw {code:'source_not_ready'};};
 await s.press('Gửi phản ánh');await s.flush();const text=JSON.stringify(s.nodes());
 assert.match(text,/Ảnh đang chờ xác minh/);assert.doesNotMatch(text,/Ảnh cần được xác minh trước/);assert.doesNotMatch(text,/Bấm gửi lại để kiểm tra kết quả/);
 assert.equal(s.nav.length,0);s.unmount();
});


test('D02 pending send keeps progress compact without a growing header',async()=>{
 const s=screen('app/(reporter)/report.tsx',{gps:validCaptureGpsMock(),pick:async()=>({canceled:false,assets:[{uri:'content://qa/progress.png',name:'progress.png',mimeType:'image/png'}]})});
 s.h.login();s.render();await s.flush();await s.tap('add-photo');await s.flush();await capturePhoto(s);await s.flush();s.input('Mô tả hiện trạng','QA progress');
 let release;s.reporter.useReporterStore.getState().submitPendingDraft=async options=>{options.onProgress({phase:'verifying',index:1,total:1,elapsedMs:1000});await new Promise(r=>release=r);throw {code:'verification_timeout'};};
 const send=s.press('Gửi phản ánh');await s.flush();
 assert.equal(s.nodes().some(n=>n.props?.testID==='submission-progress'),false,'progress must not grow the header');
 const button=s.nodes().find(n=>n.type==='Button'&&n.props.loading);assert.ok(button);assert.equal(button.props.title,'Đã tải ảnh · Đang xác minh 1/1…');assert.equal(button.props.progressPercent,undefined,'verification is indeterminate, not a measured percentage');
 const scroll=s.nodes().find(n=>n.type==='ScrollView');assert.ok(!JSON.stringify(scroll).includes('submission-progress'));
 assert.equal(s.nodes().find(n=>n.type==='InputField').props.value,'QA progress');release();await send;await s.flush();s.unmount();
});

for (const publication of [undefined, { id: 'p', report: { id: 'r' } }]) {
  test('photo viewer reuses the evidence lease until blur, shared=' + !!publication, async () => {
    let requests = 0;
    let releases = 0;
    const uri = 'file:///private/cache/qa.png';
    const download = async () => { requests++; return { uri, release() { releases++; } }; };
    const s = screen('app/(reporter)/report-detail.tsx', {
      expose: 'EvidencePreview', exportName: 'EvidencePreview',
      props: { scope: 'a/s1', reportId: 'r', evidenceId: 'e', publication, viewer: { current: null } },
      api: { downloadReportEvidenceReal: download, downloadPublicationEvidenceReal: download },
      modules: { '../../src/components/Card': { Card: 'Card' } },
    });
    const openPreview = () => s.nodes().find(n => n.type === 'Pressable').props.onPress();
    const viewer = () => s.nodes().find(n => n.type === 'ReporterPhotoViewer');
    s.render(); openPreview(); await s.flush();
    const thumbnail = s.nodes().find(n => n.type === 'Image');
    assert.equal(thumbnail.props.resizeMode, 'cover');
    thumbnail.props.onLoad(); await s.flush();
    openPreview(); await s.flush();
    assert.equal(viewer().props.uri, uri);
    viewer().props.onClose(); await s.flush();
    assert.equal(viewer(), undefined);
    openPreview(); await s.flush();
    assert.equal(viewer().props.uri, uri);
    assert.equal(requests, 1);
    assert.equal(releases, 0);
    s.blur(); await s.flush();
    assert.equal(viewer(), undefined);
    assert.equal(releases, 1);
    s.unmount();
  });
}

test('photo viewer keeps modal safe areas and bounds gesture zoom to the uncropped image', () => {
  let closed = 0;
  const s = screen('src/components/reporter/ReporterPhotoViewer.tsx', {
    exportName: 'ReporterPhotoViewer', props: { uri: 'file:///private/cache/qa.png', onClose: () => closed++ },
    modules: {
      'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'SafeAreaView' },
      'react-native-gesture-handler': {
        GestureHandlerRootView: 'GestureHandlerRootView', GestureDetector: 'GestureDetector',
        useTapGesture: config => config, usePinchGesture: config => config, usePanGesture: config => config,
        useSimultaneousGestures: (...gestures) => gestures,
      },
      'react-native-worklets': { scheduleOnUI: (worklet, ...args) => worklet(...args) },
    },
    moduleFactories: {
      'react-native-reanimated': ({ react }) => ({
        View: 'AnimatedView', useSharedValue: value => react.useRef({ value }).current,
        useAnimatedStyle: style => style(),
      }),
    },
  });
  const find = id => s.nodes().find(n => n.props.testID === id);
  const native = name => s.nodes().find(n => n.type === name);
  const transform = () => {
    s.render();
    return Array.from(flatten(native('AnimatedView').props.style).transform, entry => Object.values(entry)[0] + 0);
  };
  s.render();
  assert.equal(native('Modal').props.presentationStyle, 'fullScreen');
  assert.equal(native('SafeAreaProvider').props.children[0].type, 'SafeAreaView');
  assert.deepEqual(Array.from(native('SafeAreaView').props.edges), ['top', 'bottom', 'left', 'right']);
  const back = find('close-evidence-viewer');
  assert.equal(back.props.accessibilityLabel, 'Quay lại chi tiết phản ánh');
  assert.ok(flatten(back.props.style).minHeight >= 48);
  const toolbar = find('evidence-viewer-toolbar');
  assert.equal(flatten(toolbar.props.style).justifyContent, 'space-between');
  assert.equal(flatten(toolbar.props.style).alignItems, 'center');
  assert.deepEqual(Array.from(toolbar.props.children, child => child.props.testID), ['close-evidence-viewer', 'zoom-evidence-viewer']);
  const image = find('evidence-full-image');
  assert.equal(image.props.resizeMode, 'contain');
  assert.equal(find('zoom-evidence-viewer').props.disabled, true);
  find('evidence-viewer-canvas').props.onLayout({ nativeEvent: { layout: { width: 300, height: 400 } } });
  image.props.onLoad({ nativeEvent: { source: { width: 600, height: 800 } } });
  s.render();
  assert.equal(find('zoom-evidence-viewer').props.disabled, false);
  const [pinch, pan, doubleTap] = native('GestureDetector').props.gesture;
  doubleTap.onDeactivate({ canceled: true, x: 150, y: 200 });
  assert.deepEqual(transform(), [0, 0, 1]);
  doubleTap.onDeactivate({ canceled: false, x: 150, y: 200 });
  assert.deepEqual(transform(), [0, 0, 2]);
  pinch.onActivate({ focalX: 150, focalY: 200 });
  pinch.onUpdate({ scale: 4, focalX: 150, focalY: 200 });
  assert.deepEqual(transform(), [0, 0, 4]);
  pinch.onDeactivate();
  pan.onActivate({ translationX: 0, translationY: 0 });
  pan.onUpdate({ translationX: 1000, translationY: -1000, numberOfPointers: 1 });
  assert.deepEqual(transform(), [450, -600, 4]);
  find('zoom-evidence-viewer').props.onPress();
  assert.deepEqual(transform(), [0, 0, 1]);
  find('close-evidence-viewer').props.onPress();
  native('Modal').props.onRequestClose();
  assert.equal(closed, 2);
  s.unmount();
});
