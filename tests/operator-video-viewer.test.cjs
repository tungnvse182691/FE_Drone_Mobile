const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');

function fixture({duringOpen,preview=false}={}){
 const orientations=[];let disposed=0,downloads=0,background,scope='owner';const subscribers=new Set();
 const lease={videoUri:'file:///private/preview/video.mp4',isPreview:preview,dispose:async()=>{disposed++;}};
 const auth=()=>null;auth.subscribe=fn=>{subscribers.add(fn);return()=>subscribers.delete(fn);};
 const ui=screen('src/components/drone/OperatorSubmittedVideos.tsx',{exportName:'SubmittedVideos',expose:'SubmittedVideos',props:{scope:'owner',taskId:'task',projectId:'project'},modules:{
  'react-native':{Text:'Text',View:'View',Modal:'Modal',Pressable:'Pressable',StyleSheet:{create:s=>s},Platform:{OS:'android'},AppState:{addEventListener:(_,fn)=>{background=fn;return{remove(){}};}}},
  './VideoPreview':{VideoPreview:'VideoPreview'},'./videoOrientation':{requestVideoOrientation:async expanded=>{orientations.push(expanded);}},'../Button':{Button:'Button'},'../Card':{Card:'Card'},
  'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider',SafeAreaView:'SafeAreaView'},
  'expo-status-bar':{StatusBar:'StatusBar'},
  '../../store/auth':{useAuthStore:auth},'../../api/droneDatasetWorkflow':{operatorDatasetScope:()=>scope},
  '../../api/operatorVideoCache':{openOperatorVideo:async(...args)=>{downloads++;assert.deepEqual(args.slice(0,5),['owner','task','project','dataset','video']);await duringOpen?.(args[5],args[6],args[7]);return lease;}},
  '../../api/operatorVideoReadback':{operatorVideoError:()=> 'SAFE ERROR',listOperatorVideos:async()=>({items:[{id:'dataset',versionNo:1}],nextCursor:null}),readOperatorVideos:async()=>({videos:[{fileId:'video',sizeBytes:1048576,gpsLabel:'Cần bổ sung dữ liệu GPS'}],dataset:{telemetryStatus:'MISSING'}})},
 }});
 ui.render();
 return {...ui,orientations,disposed:()=>disposed,downloads:()=>downloads,background:()=>background('background'),invalidate:()=>{scope='other';subscribers.forEach(fn=>fn());}};
}
async function open(ui){ui.press('Xem video đã gửi');await ui.flush();ui.press('Lần nộp 1');await ui.flush();ui.press('Mở video 1 · 1,0 MB');await ui.flush();}
test('Terrain video actions keep orange refresh and light submission and playback controls',async()=>{
 const ui=fixture();try{
  const action=title=>ui.nodes().find(n=>n.props.title===title);
  const check=(title,variant='primary')=>{const n=action(title);assert.equal(n.props.appearance,'warm');assert.equal(n.props.variant,variant);const style=n.props.style;for(const st of [style].flat(Infinity).filter(Boolean))assert.equal(st.backgroundColor,undefined,'button states must own their background');};
  check('Xem video đã gửi');ui.press('Xem video đã gửi');await ui.flush();
  check('Làm mới video đã gửi');check('Lần nộp 1','secondary');ui.press('Lần nộp 1');await ui.flush();check('Mở video 1 · 1,0 MB','secondary');
  assert.match(JSON.stringify(ui.nodes()), /Cần bổ sung dữ liệu GPS/);
 }finally{ui.unmount();}
});

test('authorized preview opens a dedicated full-screen viewer; Android Back closes only viewer',async()=>{
 const ui=fixture();try{
  await open(ui);assert.equal(ui.downloads(),1);
  const modal=ui.nodes().find(n=>n.type==='Modal');assert.ok(modal);assert.equal(modal.props.visible,true);assert.equal(modal.props.presentationStyle,'fullScreen');
  const safeRoot=ui.nodes().find(n=>n.type==='SafeAreaProvider');assert.ok(safeRoot,'native Modal needs its own safe-area measurement root');
  assert.equal(ui.nodes().find(n=>n.type==='StatusBar')?.props.style,'light','Terrain viewer header needs light system icons');
  assert.match(JSON.stringify(safeRoot.props.children),/SafeAreaView/);
  assert.deepEqual(Array.from(modal.props.supportedOrientations),['portrait','landscape-left','landscape-right']);
  const frame=ui.nodes().find(n=>n.props.testID==='operator-video-frame');assert.ok(frame,'expand must live inside video frame');
  assert.match(JSON.stringify(frame.props.children),/Xem toàn màn hình/);
  const player=ui.nodes().filter(n=>n.type==='VideoPreview');assert.equal(player.length,1);assert.equal(player[0].props.expanded,true);assert.equal(player[0].props.immersive,false);
  assert.ok(ui.nodes().some(n=>n.props.accessibilityLabel==='Đóng video, quay lại chi tiết nhiệm vụ'));
  assert.match(JSON.stringify(ui.nodes()),/Video 1 · 1,0 MB/);
  ui.nodes().find(n=>n.props.accessibilityLabel==='Xem toàn màn hình').props.onPress();await ui.flush();
  assert.equal(ui.nodes().find(n=>n.type==='VideoPreview').props.immersive,true);assert.equal(ui.downloads(),1);assert.equal(ui.disposed(),0);assert.equal(ui.orientations.at(-1),true);
  assert.equal(ui.nodes().find(n=>n.type==='StatusBar')?.props.style,'light','immersive black viewer needs light system icons');
  ui.nodes().find(n=>n.type==='Modal').props.onRequestClose();await ui.flush();
  assert.equal(ui.nodes().find(n=>n.type==='VideoPreview').props.immersive,false);assert.equal(ui.orientations.at(-1),false);assert.equal(ui.disposed(),0);
  modal.props.onRequestClose();await ui.flush();assert.equal(ui.disposed(),1);assert.ok(!ui.nodes().some(n=>n.type==='Modal'));assert.equal(ui.orientations.at(-1),false);
  assert.ok(ui.nodes().some(n=>n.props.title==='Mở video 1 · 1,0 MB'));assert.equal(ui.nav.length,0);
 }finally{ui.unmount();await new Promise(resolve=>setImmediate(resolve));}
});
test('viewer opens before the source resolves; cancelling releases a late lease and preserves selection',async()=>{
 let finish;
 const ui=fixture({duringOpen:(_,progress)=>{progress(16);return new Promise(resolve=>{finish=resolve;});}});
 try {
  ui.press('Xem video đã gửi');await ui.flush();ui.press('Lần nộp 1');await ui.flush();
  const action=ui.nodes().find(n=>n.props.title==='Mở video 1 · 1,0 MB').props.onPress;
  action();action();await ui.flush();assert.equal(ui.downloads(),1);
  assert.ok(ui.nodes().some(n=>n.type==='Modal'));
  assert.ok(!ui.nodes().some(n=>n.type==='VideoPreview'));
  const row=ui.nodes().find(n=>n.props.onCancel&&n.props.percent===16);assert.ok(row);
  row.props.onCancel();finish();await ui.flush();
  assert.ok(!ui.nodes().some(n=>n.type==='Modal'));assert.equal(ui.disposed(),1);
  assert.ok(ui.nodes().some(n=>n.props.title==='Mở video 1 · 1,0 MB'));
 } finally {ui.unmount();}
});
test('the preview viewer keeps an explicit action to play the original file',async()=>{
 const originals=[],ui=fixture({preview:true,duringOpen:(_,__,original)=>originals.push(original)});
 try {
  await open(ui);ui.press('Xem video gốc');await ui.flush();
  assert.deepEqual(originals,[false,true]);assert.equal(ui.disposed(),1);
 } finally {ui.unmount();}
});
for(const close of ['header','blur','background','invalidate'])test('viewer closes and disposes authorized lease on '+close,async()=>{
 const ui=fixture();try{
  await open(ui);
  if(close==='header')ui.nodes().find(n=>n.props.accessibilityLabel==='Đóng video, quay lại chi tiết nhiệm vụ').props.onPress();
  else ui[close]();
  await ui.flush();assert.equal(ui.disposed(),1);assert.ok(!ui.nodes().some(n=>n.type==='Modal'));
 }finally{ui.unmount();await new Promise(resolve=>setImmediate(resolve));}
});
