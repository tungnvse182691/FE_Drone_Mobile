const {cameraDraftFixture,voluntarySupplementReads}=require('./helpers/reporter-capture-fixture.cjs');
const {capturePhoto}=require('./helpers/roadfe-screen.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const {screen,harness,deferred}=require('./helpers/roadfe-screen.cjs');
const report='app/(reporter)/report.tsx';
const text=s=>JSON.stringify(s.nodes());
const supplementApi=voluntarySupplementReads('fixture-report');
test('RPT restore failure is actionable, retry reads only and empty restore opens form',async()=>{
 const s=screen(report);let count=0;
 s.reporter.useReporterStore.getState().restorePendingDraft=async()=>{if(!count++)throw Error('private detail');return null;};
 s.render();await s.flush();assert.match(text(s),/Chưa thể kiểm tra lệnh đang gửi/);assert.doesNotMatch(text(s),/private detail/);
 await s.press('Thử khôi phục lại');await s.flush();assert.match(text(s),/reporter-description/);assert.equal(s.h.calls.length,0);
});
test('RPT denied GPS keeps guest capture quarantined and blocks submit before upload/login',async()=>{
 const s=screen(report,{pick:async()=>({canceled:false,assets:[{uri:'content://test-provider/a.jpg',name:'a.jpg',mimeType:'image/jpeg'}]})});
 s.render();await s.flush();s.input('Mô tả hiện trạng','Hiện trạng hư hại mặt đường');await capturePhoto(s);await s.flush();
 await s.press('Gửi phản ánh');await s.flush();assert.equal(s.h.calls.length,0);assert.ok(s.nodes().some(n=>n.props?.testID==='reporter-photo-error'));assert.equal(s.reporter.useReporterStore.getState().pendingDraft.photos.length,1);assert.ok(s.h.rows.size>0);
});
test('RPT restore never automatically replays frozen uncertain command',async()=>{
 const s=screen(report);s.h.login();const st=s.reporter.useReporterStore.getState();
 await st.savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29'}],coords:{latitude:10,longitude:106,accuracyMeters:12},submitRequested:true}));
 let sent=0;s.reporter.useReporterStore.getState().submitPendingDraft=async()=>{sent++;throw Error();};s.render();await s.flush();assert.equal(sent,0);
});

test('RPT draft database keeps one initialized handle and retries a failed initialization without clearing rows',async()=>{
 let opens=0,inits=0;const row={payload:'unchanged'};
 const h=harness({modules:{'../offline/database':{
  openDatabase:()=>{opens++;return {};},initDatabase:async()=>{if(++inits===1)throw Error('prepareAsync native failure');},
  getDraft:async()=>null,
 }}});
 h.rows.set('historical',row);const st=h.load('src/store/reporter.ts').useReporterStore.getState();
 await assert.rejects(st.restorePendingDraft());await st.restorePendingDraft();await st.restorePendingDraft();
 assert.equal(inits,2);assert.equal(opens,1);assert.equal(h.rows.get('historical'),row);
});
test('RPT photo status opened from the report retries failed hydration with a local read only', async () => {
 const form = screen(report);
 form.h.login(); form.render(); await form.flush();
 await form.tap('open-photo-status');
 assert.equal(form.nav.at(-1), '/(reporter)/uploads');
 form.unmount();
 const s = screen('app/(reporter)/uploads.tsx', { rows: form.h.rows });
 s.h.login();
 let count = 0;
 const store = s.uploads.useUploadsStore.getState();
 const hydrate = store.hydrate;
 store.hydrate = async (...args) => { if (!count++) throw Error('private hydrate error'); return hydrate(...args); };
 s.render(); await s.flush();
 assert.match(text(s), /Chưa tải được hàng đợi/);
 assert.doesNotMatch(text(s), /private hydrate error/);
 await s.press('Thử tải lại'); await s.flush();
 assert.equal(count, 2);
 assert.match(text(s), /Chưa có ảnh nào trong hàng đợi/);
 assert.equal(s.h.calls.length, 0);
 s.unmount();
});
test('RPT verified queue stays intact but cannot supply a new camera round',async()=>{
 const s=screen(report);s.h.login();const q=s.uploads.useUploadsStore.getState();const id=await q.enqueuePhoto({uriLocal:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',sizeBytes:3,checksumSha256:'a'.repeat(64)});
 s.uploads.useUploadsStore.setState({items:s.uploads.useUploadsStore.getState().items.map(i=>({...i,mediaState:'VERIFIED',fileId:'file',verifiedVersion:'fv'}))});
 // Hydration must preserve real ledger, so also update its stored verification values.
 const row=s.h.rows.get(id);row.media_state='VERIFIED';row.file_id='file';row.verified_version='fv';
 s.render();await s.flush();assert.equal(s.reporter.useReporterStore.getState().pendingDraft,null);
 assert.ok(!s.nodes().some(n=>n.props.testID==='toggle-verified-photos'||n.props.testID==='verified-photo-0'));assert.equal(s.h.rows.get(id).media_state,'VERIFIED');assert.equal(s.reporter.useReporterStore.getState().pendingDraft,null);assert.equal(s.h.calls.length,0);
});
test('RPT old restore completion cannot show private draft after account switch',async()=>{
 const s=screen(report);s.h.login();const d=deferred();let first=true;s.reporter.useReporterStore.getState().restorePendingDraft=()=>first?(first=false,d.promise):Promise.resolve(null);
 s.render();s.h.login('REPORTER','B');s.render();await s.flush();d.resolve({description:'PRIVATE_A',photos:[],coords:null});await s.flush();assert.doesNotMatch(text(s),/PRIVATE_A/);
});
test('RPT supplement 412 exposes GET review without rebasing command',async()=>{
 let reads=0;
 const api=voluntarySupplementReads('fixture-report',{report:{description:'server',createdAt:'2026-10-29'},etag:'"v2"'});
 const s=screen('app/(reporter)/report-supplement.tsx',{api:{...api,getOwnReportReal:async()=>{reads++;return api.getOwnReportReal();}},pick:async()=>({canceled:false,assets:[{uri:'content://test-provider/a.jpg',name:'a.jpg',mimeType:'image/jpeg'}]})});
 s.h.login();s.render();await s.flush();s.input('Nội dung bổ sung','Nội dung bổ sung');await capturePhoto(s);await s.flush();
 // Use the real journal/store: a bare status thrown above persistence is not
 // evidence that a first dispatch was definitively rejected by the server.
 s.h.api.submitReportSupplementReal=async()=>{throw {response:{status:412,data:{code:'concurrency_conflict'}}};};
 await s.press('Gửi bổ sung');await s.flush();assert.match(text(s),/Phát hiện xung đột/);
 assert.equal(s.reporter.useReporterStore.getState().pendingDraft.commandOutcome,'REJECTED');
 assert.equal(reads,2,'412 reloads the latest report once');
 const before=JSON.stringify(s.reporter.useReporterStore.getState().pendingDraft);await s.press('Tải bản mới nhất');await s.flush();assert.equal(reads,3);assert.equal(JSON.stringify(s.reporter.useReporterStore.getState().pendingDraft),before);
});

for(const page of ['report','report-supplement'])test(`RPT ${page} camera exception shows safe actionable error`,async()=>{
 const s=screen(`app/(reporter)/${page}.tsx`,{api:page==='report-supplement'?supplementApi:undefined,pick:async()=>{throw Error('private path');}});
 s.h.login();s.render();await s.flush();await capturePhoto(s,undefined,async()=>{throw Error('private path');});await s.flush();
 assert.match(text(s),/Không chụp được ảnh/);assert.doesNotMatch(text(s),/private path/);assert.equal(s.h.calls.length,0);
});

test('RPT supplement conflict blocks handler replay until a supported reconciliation decision',async()=>{
 const s=screen('app/(reporter)/report-supplement.tsx',{api:supplementApi,pick:async()=>({canceled:false,assets:[{uri:'content://test-provider/a.jpg',name:'a.jpg',mimeType:'image/jpeg'}]})});
 s.h.login();s.render();await s.flush();s.input('Nội dung bổ sung','Thông tin bổ sung');await capturePhoto(s);await s.flush();
 let posts=0;s.h.api.submitReportSupplementReal=async()=>{posts++;throw {status:412,code:'concurrency_conflict'};};
 await s.press('Gửi bổ sung');await s.flush();await s.press('Gửi bổ sung');await s.flush();assert.equal(posts,1);
 const command=s.reporter.useReporterStore.getState().pendingDraft;
 assert.equal(command.commandOutcome,'REJECTED');assert.equal(command.rejection.code,'concurrency_conflict');
 assert.ok(command.request,'first dispatch is recorded before the rejection');
});

for(const coords of [null,{latitude:0,longitude:0,accuracyMeters:1},{latitude:100,longitude:106,accuracyMeters:1}])test(`RPT R4 blocks invalid/absent primary GPS before upload and POST ${JSON.stringify(coords)}`,async()=>{
 const h=harness();h.login();const st=h.load('src/store/reporter.ts').useReporterStore;
 await st.getState().savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29'}],coords,preserveNullCoords:true}));
 await assert.rejects(st.getState().submitPendingDraft(),e=>e?.code==='reporter_capture_invalid');
 assert.equal(h.calls.length,0);
});

test('RPT wire preserves selected ledger GPS rather than overwriting it from form',async()=>{
 const h=harness();h.login();const q=h.load('src/store/uploads.ts').useUploadsStore;
 const id=await q.getState().enqueuePhoto({uriLocal:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',sizeBytes:3,checksumSha256:'a'.repeat(64),latitude:11,longitude:107,accuracyMeters:12,locationSource:'CAPTURE'});
 await q.getState().advanceItem(id);const st=h.load('src/store/reporter.ts').useReporterStore;
 await st.getState().savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29',itemId:id}],coords:{latitude:10,longitude:106,accuracyMeters:12}}));
 await st.getState().submitPendingDraft();const e=h.calls.find(c=>c[0]==='report')[1].evidence[0];assert.equal(e.location.latitude,11);assert.equal(e.location.longitude,107);assert.equal(h.calls.filter(c=>c[0]==='create').length,1);
});

test('RPT linked upload must match exact owned URI and media before any dispatch',async()=>{
 const h=harness();h.login();const q=h.load('src/store/uploads.ts').useUploadsStore;
 const id=await q.getState().enqueuePhoto({uriLocal:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',sizeBytes:3,checksumSha256:'a'.repeat(64),latitude:11,longitude:107,accuracyMeters:12,locationSource:'CAPTURE'});
 const st=h.load('src/store/reporter.ts').useReporterStore;
 await st.getState().savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'other.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29',itemId:id}],coords:null}));
 await assert.rejects(st.getState().submitPendingDraft(),e=>e.status===403);assert.equal(h.calls.length,0);assert.equal(h.rows.get(id).media_state,'LOCAL_READY');
});

test('RPT form opens integrated camera and never invokes standalone providers',async()=>{
 let calls=0;const provider=async()=>{calls++;throw Error('private path');};const s=screen('app/(reporter)/report.tsx',{camera:provider,library:provider});s.h.login();
 s.render();await s.flush();assert.ok(!s.nodes().some(n=>n.props.testID==='capture-pick-photo'));await s.tap('add-photo');await s.flush();assert.ok(s.nodes().some(n=>n.type==='CameraView'));assert.deepEqual(s.nav,[]);assert.equal(calls,0);assert.equal(s.h.calls.length,0);s.unmount();
});

test('RPT successful readback retains original draft command and evidence in archive',async()=>{
 const h=harness();h.login();const st=h.load('src/store/reporter.ts').useReporterStore;
 const original=await st.getState().savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29'}],coords:null}));
 await st.getState().submitPendingDraft();
 const archived=[...h.rows.values()].filter(r=>r.payload).map(r=>JSON.parse(r.payload)).find(d=>d.id===original.id&&d.retired&&d.request);
 assert.ok(archived);assert.equal(archived.commandKey,original.commandKey);assert.equal(archived.resultReportId,'report');
 await st.getState().savePendingDraft(cameraDraftFixture({description:'Nháp tiếp theo',photos:[],coords:null}));
 assert.ok([...h.rows.values()].some(r=>r.payload&&JSON.parse(r.payload).id===original.id));
});
test('RPT unknown POST survives store restart with identical body/key and no automatic replay',async()=>{
 const h=harness();h.login();const st=h.load('src/store/reporter.ts').useReporterStore;
 await st.getState().savePendingDraft(cameraDraftFixture({description:'Hiện trạng hư hại',photos:[{uri:'a.jpg',fileName:'a.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-29'}],coords:null}));
 h.api.submitReportReal=async(body,key)=>{h.calls.push(['uncertain',JSON.stringify(body),key]);throw {code:'ERR_NETWORK'};};
 await assert.rejects(st.getState().submitPendingDraft());const command=st.getState().pendingDraft;
 const restarted=harness({rows:h.rows});restarted.login();const next=restarted.load('src/store/reporter.ts').useReporterStore;
 await next.getState().restorePendingDraft();assert.equal(restarted.calls.length,0);assert.equal(next.getState().pendingDraft.commandKey,command.commandKey);
 await next.getState().submitPendingDraft();const replay=restarted.calls.find(c=>c[0]==='report');assert.equal(JSON.stringify(replay[1]),JSON.stringify(command.request));assert.equal(replay[2],command.commandKey);
});

for(const page of ['report','report-supplement'])test(`RPT ${page} two captures from camera produce two distinct durable photos`,async()=>{
 const s=screen(`app/(reporter)/${page}.tsx`,{api:page==='report-supplement'?supplementApi:undefined,pick:async()=>({canceled:false,assets:[{uri:'content://test-provider/a.jpg',name:'a.jpg',mimeType:'image/jpeg'}]})});
 s.h.login();s.render();await s.flush();await capturePhoto(s);await s.flush();await capturePhoto(s);await s.flush();const draft=s.reporter.useReporterStore.getState().pendingDraft;assert.equal(draft.photos.length,2);assert.notEqual(draft.photos[0].uri,draft.photos[1].uri);assert.equal(draft.photos[1].photoLocation,null);
});
for(const page of ['report','report-supplement'])test(`RPT ${page} camera permission exception is safely shown`,async()=>{
 const s=screen(`app/(reporter)/${page}.tsx`,{api:page==='report-supplement'?supplementApi:undefined,modules:{'expo-camera':{CameraView:'CameraView',useCameraPermissions:()=>[{granted:false},async()=>{throw Error('private native error');}]}}});
 s.h.login();s.render();await s.flush();if(page==='report')await s.press('Cấp quyền');else await s.tap('add-photo');await s.flush();assert.match(text(s),/Không mở được camera/);assert.doesNotMatch(text(s),/private native error/);
});

for(const page of ['report','report-supplement'])test(`takeover ${page} third capture allocates no media and removed primary can be retaken`,async()=>{
 const {mediaRuntime}=require('./helpers/reporter-media.cjs');let sealed=0;
 const r=mediaRuntime({autoSources:true});r.modules['./reporterMediaVault']={sealReporterPhoto:async()=>{sealed++;return undefined;}};
 const s=screen(`app/(reporter)/${page}.tsx`,{api:page==='report-supplement'?supplementApi:undefined,pick:async()=>({canceled:false,assets:[{uri:'content://test-provider/a.jpg',name:'a.jpg',mimeType:'image/jpeg'}]}),modules:{'../../src/api/reporterLocalMedia':r.load()}});
 s.h.login();s.render();await s.flush();await capturePhoto(s);await s.flush();
 assert.equal(sealed,0);const before=[...r.files.keys()];
 await capturePhoto(s);await s.flush();const afterTwo=[...r.files.keys()];await capturePhoto(s);await s.flush();assert.equal(sealed,0);assert.deepEqual([...r.files.keys()],afterTwo);
 assert.equal(s.nodes().filter(n=>n.type==='Image'&&n.props.source?.uri).length,2);assert.doesNotMatch(text(s),/Không mở được thư viện/);
 await s.tap('remove-photo-0');await s.flush();await capturePhoto(s);await s.flush();
 assert.equal(sealed,0);assert.equal(s.nodes().filter(n=>n.type==='Image'&&n.props.source?.uri).length,2);
 for(const uri of before)assert.ok(r.files.has(uri));assert.equal(s.h.calls.filter(c=>c[0]==='report').length,0);s.unmount();
});
