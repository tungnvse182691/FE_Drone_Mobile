const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { harness: roadHarness } = require('./helpers/roadfe-screen.cjs');

function harness(location = { getForegroundPermissionsAsync: async () => ({ status: 'denied' }) }, timers = { setTimeout, clearTimeout }) {
  const state = [], refs = [], effects = [], captures = [];
  let stateSlot = 0, refSlot = 0, effectSlot = 0, rendered, appStateListener;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const slot = stateSlot++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = typeof value === 'function' ? value(state[slot]) : value; }];
    },
    useRef(initial) { const slot = refSlot++; return refs[slot] ??= { current: initial }; },
    useEffect(effect, deps) {
      const slot = effectSlot++;
      const previous = effects[slot];
      if (previous && deps && deps.every((value, index) => Object.is(value, previous.deps[index]))) return;
      previous?.cleanup?.();
      effects[slot] = { deps, cleanup: effect() };
    },
  };
  const module = { exports: {} };
  const deps = {
    react: { ...react, default: react },
    'react-native': { Pressable:'Pressable',Text:'Text',View:'View',ScrollView:'ScrollView',AppState:{currentState:'active',addEventListener:(_,fn)=>{appStateListener=fn;return {remove(){appStateListener=undefined;}};}}, StyleSheet: { create: value => value, absoluteFill: {} } },
    'react-native-gesture-handler': { GestureHandlerRootView: 'GestureRoot', GestureDetector: 'GestureDetector', usePinchGesture: config => config },
    'expo-camera': { CameraView: 'CameraView', useCameraPermissions: () => [{ granted: true }, () => {}] },
    'expo-location': location,
    '../api/photoLocation': roadHarness({ modules: { 'expo-location': location } }).load('src/api/photoLocation.ts'),
    '@expo/vector-icons': { MaterialIcons: 'Icon' },
    './Button': { Button: 'Button' },
    '../design-tokens': { colors: {}, radius: {}, spacing: {}, typography: {}, warmColors: {}, warmTypography: {} },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ViewFinder.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, require: name => deps[name], ...timers });
  function nodes(root, found = []) {
    if (Array.isArray(root)) root.forEach(item => nodes(item, found));
    else if (root && typeof root === 'object') { found.push(root); nodes(root.props?.children, found); }
    return found;
  }
  function render(props) {
    stateSlot = refSlot = effectSlot = 0;
    rendered = module.exports.ViewFinder({ defectType: '', onCapture: photo => captures.push(photo), ...props });
    const all = nodes(rendered);
    return { retry:all.find(node=>node.props?.accessibilityLabel==='Lấy lại GPS'), camera: all.find(node => node.type === 'CameraView'), shutter: all.find(node => node.props?.testID === 'capture-button'), texts: all.filter(node => node.type === 'Text').map(node => node.props.children.flat().join('')),
      control: label => all.find(node => node.props?.accessibilityLabel === label), pinch: all.find(node => node.type === 'GestureDetector')?.props.gesture };
  }
  return { render, captures, appState:value=>appStateListener?.(value), dispose: () => effects.forEach(effect => effect?.cleanup?.()) };
}

test('Crew switches back → front → back with a teardown commit, ignores stale ready, and can capture again', async () => {
  const h = harness();
  const render = () => h.render({ appearance: 'crew', taskKey: 'A' });
  let ui = render();
  ui.camera.props.onCameraReady();
  ui = render();
  const back = ui.camera;
  const flip = ui.control('Đổi máy ảnh trước/sau');
  assert.ok(flip);
  flip.props.onPress();
  flip.props.onPress();
  back.props.onCameraReady();
  assert.equal(render().camera, undefined, 'previous native camera must be removed before mounting front');
  ui = render();
  assert.equal(ui.camera.props.facing, 'front');
  assert.equal(ui.shutter.props.disabled, true);
  assert.equal(ui.control('Đổi máy ảnh trước/sau').props.disabled, true);
  back.props.onCameraReady();
  ui = render();
  assert.equal(ui.shutter.props.disabled, true);
  const front = ui.camera;
  front.props.onCameraReady();
  front.props.ref.current = { takePictureAsync: async () => ({ uri: 'file://front' }) };
  ui = render();
  await ui.shutter.props.onPress();
  ui.control('Đổi máy ảnh trước/sau').props.onPress();
  assert.equal(render().camera, undefined);
  ui = render();
  assert.equal(ui.camera.props.facing, 'back');
  front.props.onMountError();
  assert.equal(render().shutter.props.disabled, true);
  ui.camera.props.onCameraReady();
  ui.camera.props.ref.current = { takePictureAsync: async () => ({ uri: 'file://back' }) };
  await render().shutter.props.onPress();
  assert.deepEqual(h.captures.map(photo => photo.uri), ['file://front', 'file://back']);
  h.dispose();
});

test('Crew uses native zoom with buttons and a separate pinch surface, resetting across lenses and focus', async () => {
  const h = harness();
  const render = (active = true, taskKey = 'A') => h.render({ appearance: 'crew', active, taskKey });
  let ui = render();
  ui.camera.props.onCameraReady();
  ui = render();
  assert.equal(ui.camera.props.zoom, 0);
  ui.control('Phóng to').props.onPress();
  ui = render();
  assert.equal(ui.camera.props.zoom, 0.1);
  ui.camera.props.ref.current = { takePictureAsync: async () => ({ uri: 'file://pinch-should-not-capture' }) };
  ui.pinch.onActivate();
  ui.pinch.onUpdate({ scale: 16 });
  await ui.shutter.props.onPress();
  assert.equal(h.captures.length, 0);
  ui.pinch.onFinalize();
  ui = render();
  assert.equal(ui.camera.props.zoom, 1);
  assert.equal(ui.control('Phóng to').props.disabled, true);
  ui.control('Thu nhỏ').props.onPress();
  ui = render();
  assert.equal(ui.camera.props.zoom, 0.9);
  const stalePinch = ui.pinch;
  ui.control('Đổi máy ảnh trước/sau').props.onPress();
  render();
  ui = render();
  assert.equal(ui.camera.props.zoom, 0);
  stalePinch.onActivate();
  stalePinch.onUpdate({ scale: 16 });
  assert.equal(render().camera.props.zoom, 0);
  ui.camera.props.onCameraReady();
  render().control('Phóng to').props.onPress();
  assert.equal(render().camera.props.zoom, 0.1);
  h.appState('background');
  assert.equal(render().camera, undefined);
  h.appState('active');
  render();
  assert.equal(render().camera.props.zoom, 0);
  const other = h.render({ taskKey: 'operator-B' });
  assert.equal(other.pinch, undefined);
  assert.equal(other.control('Phóng to'), undefined);
  h.dispose();
});

test('Crew camera never stays on startup indefinitely and retries with a fresh native session', () => {
  const pending = new Map();
  const h = harness(undefined, {
    setTimeout(callback, delay) { pending.set(callback, delay); return callback; },
    clearTimeout(callback) { pending.delete(callback); },
  });
  const render = () => h.render({ appearance: 'crew', taskKey: 'A' });
  const old = render().camera;
  const cameraTimeouts = [...pending].filter(([, delay]) => delay === 10000);
  assert.equal(cameraTimeouts.length, 1);
  cameraTimeouts[0][0]();
  assert.equal(render().shutter.props.disabled, true);
  render().control('Thử lại camera').props.onPress();
  assert.equal(render().camera, undefined);
  let ui = render();
  assert.notEqual(ui.camera.props.key, old.props.key);
  old.props.onCameraReady();
  assert.equal(render().shutter.props.disabled, true);
  ui.camera.props.onMountError();
  ui = render();
  assert.ok(ui.control('Thử lại camera'));
  assert.equal(ui.control('Đổi máy ảnh trước/sau').props.disabled, false);
  h.dispose();
  assert.equal(pending.size, 0);
});

function gpsWatch(onStart){
  return {Accuracy:{High:4},getForegroundPermissionsAsync:async()=>({status:'granted'}),watchPositionAsync:async(...args)=>onStart(...args)};
}

test('Crew previews GPS before shutter, retries, and reacquires after returning from Settings',async()=>{
  let reads=0;const fixes=[],statuses=[];
  let removed=0;
  const h=harness(gpsWatch((_,update)=>{
    update({timestamp:Date.now(),coords:{latitude:++reads,longitude:106,accuracy:5}});
    return {remove(){removed++;}};
  }));
  const props={active:true,taskKey:'A',freshLocationOnCapture:true,onCoordsChange:v=>fixes.push(v),onLocationStatusChange:v=>statuses.push(v)};
  let ui=h.render(props);await new Promise(done=>setImmediate(done));
  assert.equal(reads,1);assert.equal(fixes.at(-1).latitude,1);assert.equal(statuses.at(-1),'ready');
  ui=h.render(props);assert.ok(ui.retry);ui.retry.props.onPress();h.render(props);await new Promise(done=>setImmediate(done));assert.equal(reads,2);
  h.appState('background');h.render(props);h.appState('active');h.render(props);await new Promise(done=>setImmediate(done));assert.equal(reads,3);
  h.dispose();assert.equal(removed,3);
});

test('Crew denied preview reports unavailable and can retry after permission is granted',async()=>{
  let granted=false,reads=0;const statuses=[];
  const permission=async()=>({status:granted?'granted':'denied'});
  const h=harness({...gpsWatch((_,update)=>{reads++;update({timestamp:Date.now(),coords:{latitude:10,longitude:106,accuracy:5}});return {remove(){}};}),getForegroundPermissionsAsync:permission,requestForegroundPermissionsAsync:permission});
  const props={active:true,freshLocationOnCapture:true,onLocationStatusChange:v=>statuses.push(v)};
  h.render(props);await new Promise(done=>setImmediate(done));assert.equal(reads,0);assert.equal(statuses.at(-1),'unavailable');
  granted=true;h.render(props).retry.props.onPress();h.render(props);await new Promise(done=>setImmediate(done));assert.equal(reads,1);assert.equal(statuses.at(-1),'ready');h.dispose();
});

test('Crew shutter takes the photo while GPS is pending and ignores a later fix for that photo',async()=>{
  let update,finishPhoto;const photos=[];
  const h=harness(gpsWatch((_,fn)=>{update=fn;return {remove(){}};}));
  const props={active:true,taskKey:'A',freshLocationOnCapture:true,onCapture:(_,meta)=>photos.push(meta)};
  let ui=h.render(props);await new Promise(done=>setImmediate(done));
  ui.camera.props.ref.current={takePictureAsync:()=>new Promise(done=>{finishPhoto=done;})};ui.camera.props.onCameraReady();ui=h.render(props);
  const pending=ui.shutter.props.onPress();assert.equal(typeof finishPhoto,'function');
  update({timestamp:Date.now(),coords:{latitude:10,longitude:106,accuracy:5}});
  finishPhoto({uri:'file://photo'});await pending;assert.equal(photos[0].coordinates,null);h.dispose();
});

test('Crew shutter passes the latest eligible preview fix with its native timestamp', async () => {
  let watches=0,update;
  const h=harness(gpsWatch((_,fn)=>{watches++;update=fn;return {remove(){}};}));
  const metadata=[];
  const props={active:true,taskKey:'A',freshLocationOnCapture:true,onCapture:(photo,meta)=>metadata.push(meta)};
  let ui=h.render(props);await new Promise(done=>setImmediate(done));
  ui.camera.props.ref.current={takePictureAsync:async()=>({uri:'file://photo'})};
  ui.camera.props.onCameraReady();ui=h.render(props);
  const timestamp=Date.now();update({timestamp,coords:{latitude:10,longitude:106,accuracy:5}});
  await ui.shutter.props.onPress();await ui.shutter.props.onPress();
  assert.equal(metadata.length,2);
  assert.equal(watches,1);assert.equal(metadata[0].coordinates.source,'CAPTURE');
  assert.equal(metadata[0].coordinates.acquiredAt,new Date(timestamp).toISOString());
  assert.ok(Date.parse(metadata[0].capturedAt)>=timestamp);
  h.dispose();
});

test('Crew does not admit a photo when focus changes during shutter', async () => {
  let resolve,shots=0;
  const h=harness(gpsWatch(()=>({remove(){}})));
  let ui=h.render({active:true,taskKey:'A',freshLocationOnCapture:true});
  ui.camera.props.ref.current={takePictureAsync:()=>{shots++;return new Promise(done=>{resolve=done;});}};
  ui.camera.props.onCameraReady();ui=h.render({active:true,taskKey:'A',freshLocationOnCapture:true});
  const pending=ui.shutter.props.onPress();await new Promise(done=>setImmediate(done));
  h.render({active:false,taskKey:'A',freshLocationOnCapture:true});
  resolve({uri:'file://photo'});
  await pending;assert.equal(shots,1);assert.equal(h.captures.length,0);h.dispose();
});

test('camera task A → B → A and focus changes remount preview and require fresh ready event', async () => {
  const h = harness();
  let ui = h.render({ active: true, taskKey: 'A', facing: 'back' });
  assert.match(ui.camera.props.key, /^A:back:/);
  assert.equal(ui.shutter.props.disabled, true);
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'back' });
  assert.equal(ui.shutter.props.disabled, false);
  const staleReady = ui.camera.props.onCameraReady;
  ui = h.render({ active: false, taskKey: 'A', facing: 'back' });
  assert.equal(ui.camera, undefined);
  assert.equal(ui.shutter.props.disabled, true);
  ui = h.render({ active: true, taskKey: 'B', facing: 'back' });
  staleReady();
  ui = h.render({ active: true, taskKey: 'B', facing: 'back' });
  assert.match(ui.camera.props.key, /^B:back:/);
  assert.equal(ui.shutter.props.disabled, true);
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'B', facing: 'back' });
  assert.equal(ui.shutter.props.disabled, false);
  ui = h.render({ active: false, taskKey: 'B', facing: 'back' });
  assert.equal(ui.camera, undefined);
  ui = h.render({ active: true, taskKey: 'A', facing: 'back' });
  assert.equal(ui.shutter.props.disabled, true);
  h.dispose();
});

test('camera facing and mount failure disable shutter with native reason, independent of FIELD guard', () => {
  const h = harness();
  let ui = h.render({ active: true, taskKey: 'A', facing: 'back' });
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'front' });
  assert.equal(ui.shutter.props.disabled, true);
  ui.camera.props.onMountError();
  ui = h.render({ active: true, taskKey: 'A', facing: 'front' });
  assert.match(ui.shutter.props.accessibilityLabel, /Camera không khởi động/);
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', disabled: true, disabledReason: 'Nhiệm vụ chưa đủ quyền.' });
  assert.equal(ui.shutter.props.disabled, true);
  assert.equal(ui.shutter.props.accessibilityLabel, 'Nhiệm vụ chưa đủ quyền.');
  assert.ok(!ui.texts.some(text => text.includes('CHƯA CÓ PHÂN LOẠI')));
  h.dispose();
});

test('camera rapid capture accepts one shot and discards photo after screen loses focus', async () => {
  const h = harness();
  let resolve, shots = 0;
  let ui = h.render({ active: true, taskKey: 'A' });
  ui.camera.props.ref.current = { takePictureAsync: () => { shots++; return new Promise(done => { resolve = done; }); } };
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A' });
  ui.shutter.props.onPress();
  ui.shutter.props.onPress();
  assert.equal(shots, 1);
  h.render({ active: false, taskKey: 'A' });
  h.render({ active: true, taskKey: 'A' });
  resolve({ uri: 'file://photo' });
  await new Promise(done => setImmediate(done));
  assert.equal(h.captures.length, 0);
  h.dispose();
});

test('capture finishing after a camera switch cannot keep the next session locked', async () => {
  const h = harness(), shooting = [];
  const onShootingChange = value => shooting.push(value);
  let finishBack, finishFront, backShots = 0, frontShots = 0;
  let ui = h.render({ active: true, taskKey: 'A', facing: 'back', onShootingChange });
  ui.camera.props.ref.current = { takePictureAsync: () => { backShots++; return new Promise(done => { finishBack = done; }); } };
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'back', onShootingChange });
  ui.shutter.props.onPress();
  assert.equal(shooting.at(-1), true);
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  assert.equal(shooting.at(-1), false);
  ui.camera.props.ref.current = { takePictureAsync: () => { frontShots++; return new Promise(done => { finishFront = done; }); } };
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  assert.equal(ui.shutter.props.disabled, false);
  ui.shutter.props.onPress();
  assert.equal(frontShots, 1);
  finishBack({ uri: 'file://stale-back' });
  await new Promise(done => setImmediate(done));
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  assert.equal(ui.shutter.props.disabled, true);
  assert.equal(shooting.at(-1), true);
  finishFront({ uri: 'file://front' });
  await new Promise(done => setImmediate(done));
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  assert.equal(ui.shutter.props.disabled, false);
  assert.equal(backShots, 1);
  assert.deepEqual(h.captures.map(photo => photo.uri), ['file://front']);
  h.dispose();
});

test('capture → switch camera → capture keeps both completed photos', async () => {
  const h = harness(), shooting = [];
  const onShootingChange = value => shooting.push(value);
  let ui = h.render({ active: true, taskKey: 'A', facing: 'back', onShootingChange });
  ui.camera.props.ref.current = { takePictureAsync: async () => ({ uri: 'file://back' }) };
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'back', onShootingChange });
  await ui.shutter.props.onPress();
  assert.equal(shooting.at(-1), false);
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  ui.camera.props.ref.current = { takePictureAsync: async () => ({ uri: 'file://front' }) };
  ui.camera.props.onCameraReady();
  ui = h.render({ active: true, taskKey: 'A', facing: 'front', onShootingChange });
  assert.equal(ui.shutter.props.disabled, false);
  await ui.shutter.props.onPress();
  assert.deepEqual(h.captures.map(photo => photo.uri), ['file://back', 'file://front']);
  h.dispose();
});
