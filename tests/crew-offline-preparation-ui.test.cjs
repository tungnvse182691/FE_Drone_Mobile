const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
function fixture({initialStatus='NOT_DOWNLOADED',afterStatus='READY',editorReady=true,error=null,reason,onOpenLocalDraft,inspectionErrors=0,deemphasized=false}={}){
 const pending=deferred();let calls=0,current=true,status=initialStatus,pushes=[],reads=0,focus;
 const s=screen('src/components/crew/CrewOfflinePreparation.tsx',{exportName:'CrewOfflinePreparation',props:{projectId:'project',taskId:'task',onOpenLocalDraft,deemphasized},modules:{
  '@expo/vector-icons':{MaterialIcons:'MaterialIcons'},
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>({actor:'crew'}),sameQueueIdentity:()=>current},
  '../../api/crewOfflinePreparation':{
   inspectCrewOfflinePreparationState:async()=>{if(++reads<=inspectionErrors)throw Error('capability_probe_failed');return {status,reason,snapshot:status==='READY'||status==='PARTIAL'?{id:'snapshot',downloadedAt:'2026-12-09T02:30:00Z',taskVersion:'test-version'}:null,editorReady:status==='READY'};},
   recoverAndDownloadCrewOfflineTask:async()=>{calls++;await pending.promise;if(error)throw error;status=afterStatus;return {snapshot:{id:'snapshot'},editorReady};},
  },
 },moduleFactories:{'expo-router':({react})=>({
  useFocusEffect:cb=>{focus=cb;react.useEffect(cb,[cb]);},useRouter:()=>({push:p=>pushes.push(p)}),
 })}});s.render();
 return {s,pending,calls:()=>calls,reads:()=>reads,focus:()=>focus(),pushes:()=>pushes,button:()=>s.nodes().find(n=>n.type==='Button'),buttons:()=>s.nodes().filter(n=>n.type==='Button'),switch:()=>current=false,text:()=>JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children))};
}
test('Preparation never mutates on mount, locks double tap and transitions to READY with single CTA',async()=>{
 const h=fixture();await h.s.flush();assert.equal(h.calls(),0);assert.equal(h.buttons().length,1);assert.equal(h.button().props.title,'Tải nhiệm vụ');
 assert.equal(h.reads(),1,'first focus performs exactly one inspection');
 assert.match(h.text(),/Cần có mạng/);
 h.button().props.onPress();h.button().props.onPress();h.s.render();assert.equal(h.calls(),1);assert.equal(h.button().props.disabled,true);assert.match(h.text(),/Đang tải nhiệm vụ/);
 h.pending.resolve();await h.s.flush();assert.equal(h.buttons().length,1);assert.match(h.text(),/Đã có bản lưu/);assert.equal(h.button().props.title,'Mở nhiệm vụ');
 assert.doesNotMatch(h.text(),/Sẵn sàng (offline|ngoại tuyến)/);
 assert.doesNotMatch(h.text(),/gia hạn quyền|đủ điều kiện tác nghiệp/);
 h.button().props.onPress();assert.deepEqual(JSON.parse(JSON.stringify(h.pushes()[0])),{pathname:'/(crew)/wo-detail',params:{id:'task',projectId:'project',offline:'1'}});assert.equal(h.calls(),1);h.s.unmount();
});
test('Preparation does not claim ready when editorReady is false (PARTIAL state)',async()=>{
 const h=fixture({afterStatus:'PARTIAL',editorReady:false});await h.s.flush();h.button().props.onPress();h.pending.resolve();await h.s.flush();
 assert.match(h.text(),/Chưa đủ dữ liệu ngoại tuyến/);assert.doesNotMatch(h.text(),/Sẵn sàng (offline|ngoại tuyến)/);assert.equal(h.button().props.title,'Cập nhật nhiệm vụ');h.s.unmount();
});
test('Preparation keeps single CTA on NEEDS_CONFIRMATION without showing two buttons',async()=>{
 const h=fixture({error:Error('offline_session_recovery_required')});await h.s.flush();h.button().props.onPress();h.pending.resolve();await h.s.flush();
 assert.equal(h.buttons().length,1);assert.equal(h.button().props.title,'Xác nhận lại');assert.match(h.text(),/Cần xác nhận/);h.s.unmount();
});
test('Preparation native gate disables action and reports unavailable',async()=>{
 const h=fixture({initialStatus:'UNAVAILABLE'});await h.s.flush();
 assert.equal(h.button().props.disabled,true);assert.match(h.text(),/Chưa đủ điều kiện ngoại tuyến/);assert.equal(h.calls(),0);h.s.unmount();
});
test('Preparation suppresses stale result after account switch',async()=>{
 const h=fixture();await h.s.flush();h.button().props.onPress();h.switch();h.pending.resolve();await h.s.flush();
 assert.doesNotMatch(h.text(),/Sẵn sàng offline/);h.s.unmount();
});

test('unsupported Signed Offline offers only the authorized Local Draft action',async()=>{
 let opens=0;const h=fixture({initialStatus:'UNAVAILABLE',reason:'ANDROID_UNSUPPORTED',onOpenLocalDraft:()=>opens++});await h.s.flush();
 assert.match(h.text(),/Android hiện tại/);assert.match(h.text(),/nháp/);
 const local=h.buttons().find(n=>n.props.title==='Mở hồ sơ để lưu nháp');assert.ok(local);
 local.props.onPress();assert.equal(opens,1);assert.equal(h.calls(),0);
 h.switch();local.props.onPress();assert.equal(opens,1);h.s.unmount();
 const blocked=fixture({initialStatus:'UNAVAILABLE',reason:'ANDROID_UNSUPPORTED'});await blocked.s.flush();
 assert.equal(blocked.buttons().some(n=>n.props.title==='Mở hồ sơ để lưu nháp'),false);blocked.s.unmount();
});

test('capability inspection failure retries a read, and successful focus clears the inspection warning',async()=>{
 for(const retry of ['button','focus']){
  const h=fixture({inspectionErrors:1});await h.s.flush();
  assert.match(h.text(),/Chưa kiểm tra được/);assert.equal(h.button().props.disabled,false);
  if(retry==='button')h.button().props.onPress();else h.focus();
  await h.s.flush();assert.equal(h.calls(),0);assert.equal(h.reads(),2);
  assert.doesNotMatch(h.text(),/Chưa kiểm tra được/);assert.equal(h.button().props.title,'Tải nhiệm vụ');h.s.unmount();
 }
});


test('Native signing unavailable stays distinct from a network failure', async () => {
 const h = fixture({initialStatus:'UNAVAILABLE',reason:'NATIVE_ACCEPTANCE_PENDING',onOpenLocalDraft:()=>{}});
 await h.s.flush();
 assert.match(h.text(), /Lưu nháp trên máy/);
 assert.match(h.text(), /chưa xác nhận được khả năng ký ngoại tuyến/);
 assert.doesNotMatch(h.text(), /Cần kết nối mạng/);
 assert.doesNotMatch(h.text(), /nghiệm thu|bản phát hành|Ký ngoại tuyến chưa khả dụng/);
 assert.equal(h.buttons().length, 1);
 assert.equal(h.button().props.title, 'Mở hồ sơ để lưu nháp');
 assert.equal(h.calls(), 0);
 h.s.unmount();
});

test('Preparation details are collapsed by default and only disclose retained metadata without mutation',async()=>{
 const h=fixture({initialStatus:'READY'});await h.s.flush();
 const details=()=>h.s.nodes().find(n=>n.props.accessibilityLabel==='Chi tiết chuẩn bị ngoại tuyến');
 assert.equal(details().props.accessibilityState.expanded,false);
 assert.doesNotMatch(h.text(),/test-version|Đã tải:|gia hạn quyền/);
 const reads=h.reads();details().props.onPress();h.s.render();
 assert.equal(details().props.accessibilityState.expanded,true);
 assert.match(h.text(),/test-version/);assert.match(h.text(),/Đã tải:/);assert.match(h.text(),/không gia hạn quyền/);
 assert.equal(h.calls(),0);assert.equal(h.reads(),reads);assert.equal(h.pushes().length,0);
 details().props.onPress();h.s.render();assert.doesNotMatch(h.text(),/test-version/);h.s.unmount();
});

test('Preparation distinguishes download, update, confirmation and navigation without inventing expiry or execution permission',async()=>{
 for(const [status,title,heading] of [
  ['NOT_DOWNLOADED','Tải nhiệm vụ','Chưa tải nhiệm vụ'],
  ['NEEDS_UPDATE','Cập nhật nhiệm vụ','Cần cập nhật'],
  ['NEEDS_CONFIRMATION','Xác nhận lại','Cần xác nhận lại'],
  ['READY','Mở nhiệm vụ','Đã có bản lưu'],
 ]){
  const h=fixture({initialStatus:status});await h.s.flush();
  assert.equal(h.button().props.title,title);assert.ok(h.text().includes(heading));
  assert.doesNotMatch(h.text(),/HYBRID|FULL_SIGNED|snapshot|authority|crypto|hash|journal|Sẵn sàng (offline|ngoại tuyến)|hết hiệu lực/);
  assert.equal(h.calls(),0);assert.equal(h.pushes().length,0);h.s.unmount();
 }
});

test('G05C submitted tasks keep offline download secondary and retain explicit recovery access',async()=>{
 const h=fixture({deemphasized:true,initialStatus:'NEEDS_CONFIRMATION'});await h.s.flush();
 assert.equal(h.buttons().length,0);assert.match(h.text(),/Cần xác nhận lại/);assert.equal(h.calls(),0);
 const toggle=h.s.nodes().find(n=>n.props.accessibilityLabel==='Mở tùy chọn ngoại tuyến và khôi phục');
 assert.equal(toggle.props.accessibilityState.expanded,false);toggle.props.onPress();h.s.render();
 assert.equal(h.button().props.title,'Xác nhận lại');assert.equal(h.button().props.variant,'secondary');
 h.button().props.onPress();assert.equal(h.calls(),1);h.pending.resolve();await h.s.flush();h.s.unmount();
});

test('Preparation loading distinguishes read-only inspection and confirmation from task download',async()=>{
 const h=fixture({initialStatus:'NEEDS_CONFIRMATION'});
 assert.match(h.text(),/Đang kiểm tra bản lưu/);assert.equal(h.calls(),0);
 await h.s.flush();h.button().props.onPress();h.s.render();
 assert.match(h.text(),/Đang xác nhận lại/);assert.equal(h.button().props.disabled,true);
 assert.equal(h.calls(),1);h.pending.resolve();await h.s.flush();h.s.unmount();
});

test('Preparation failure keeps retained data and does not expose raw transport errors',async()=>{
 const h=fixture({error:Error('Request failed with status code 400 {"code":"private_error"}')});
 await h.s.flush();h.button().props.onPress();h.pending.resolve();await h.s.flush();
 assert.match(h.text(),/Dữ liệu đã lưu vẫn được giữ/);assert.equal(h.button().props.title,'Thử lại');
 assert.doesNotMatch(h.text(),/Request failed|400|private_error|Sẵn sàng/);h.s.unmount();
});
