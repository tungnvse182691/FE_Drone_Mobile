const {cameraDraftFixture,voluntarySupplementReads}=require('./helpers/reporter-capture-fixture.cjs');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {screen,deferred,capturePhoto} = require('./helpers/roadfe-screen.cjs');
const input={description:'Private fixture from guest A',photos:[{uri:'cache://guest-a.jpg',fileName:'fixture.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-28T00:00:00Z'}],coords:{latitude:10,longitude:106,accuracyMeters:5}};
const token = h => ({user:{id:'B',role_code:'REPORTER'},accessToken:h.jwt('B')});

for(const method of ['login','otp'])test('RPT-01 real '+method+' screen restores only owned data, not guest A',async()=>{
  let s;
  s=screen(method==='login'?'app/(auth)/index.tsx':'app/(auth)/otp-verify.tsx',{
    login:async()=>token(s.h),api:{verifyReporterOtpReal:async()=>({email:'fixture@example.test',tokens:token(s.h)})},
  });
  await s.reporter.useReporterStore.getState().savePendingDraft(cameraDraftFixture(input));
  const before=JSON.stringify([...s.h.rows]);s.render();
  if(method==='login'){s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-only');}
  else{s.nodes().find(n=>n.type==='TextInput').props.onChangeText('123456');s.render();}
  await s.press(method==='login'?'Đăng nhập':'Xác nhận OTP');await s.flush();
  assert.equal(s.h.getAuth().user.id,'B');
  if(method==='login'){
    assert.deepEqual(s.nav,[],'login commits session; root owns restore/navigation');
    const segments=['(auth)'],router={replace:p=>s.nav.push(p)};
    const auth=Object.assign(f=>f(s.h.getAuth()),{getState:()=>s.h.getAuth()});
    const root=screen('app/_layout.tsx',{expose:'AuthGuard',exportName:'AuthGuard',props:{children:'Stack'},modules:{
      '../src/components/AppFontGate':{AppFontGate:'AppFontGate'},
      '../src/store/auth':{useAuthStore:auth},'../src/store/reporter':s.reporter,'../src/store/uploads':s.uploads,
      '../src/api/uploads':s.h.load('src/api/uploads.ts'),'expo-router':{useSegments:()=>segments,useRouter:()=>router},
      '@tanstack/react-query':{QueryClient:class{}},'expo-font':{},'expo-status-bar':{},'@expo-google-fonts/roboto':{},'react-native-gesture-handler':{},'../src/components/Toast':{Toast:'Toast'},
    }});root.render();await root.flush();root.unmount();
  }
  assert.equal(s.nav.at(-1),'/(reporter)/home');
  assert.equal(s.reporter.useReporterStore.getState().pendingDraft,null);
  assert.equal(JSON.stringify([...s.h.rows]),before);assert.equal(s.h.calls.length,0);
  assert.doesNotMatch(JSON.stringify(s.nodes()),/không tự chuyển/);
  if(method==='login'){
    const logo=s.nodes().find(n=>n.props.accessibilityLabel==='Logo Bê tông Hoàng Hải');
    assert.equal(logo.props.style.width,112);
    assert.equal(logo.props.resizeMode,'contain');
    assert.equal(s.nodes().find(n=>n.type==='ScrollView').props.contentContainerStyle.flexGrow,1);
  }
  s.unmount();
});

for(const change of ['actor','logout','session','environment','aba','unmount'])test('late login response is fenced after '+change,async()=>{
  const pending=deferred(),s=screen('app/(auth)/index.tsx',{login:()=>pending.promise});s.render();
  s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-only');
  const request=s.press('Đăng nhập');
  if(change==='environment')s.h.client.defaults.baseURL='other-env';
  else if(change==='unmount')s.unmount();
  else if(change==='aba'){s.h.login();s.h.logout();}
  else if(change==='logout'){s.h.login();s.h.logout();}
  else s.h.login('REPORTER',change==='actor'?'other':'B');
  const current=s.h.getAuth();pending.resolve(token(s.h));await request;
  assert.equal(s.h.getAuth(),current);assert.equal(s.nav.length,0);
});

for(const file of ['report','report-supplement'])for(const change of ['actor','logout','session','environment','aba','unmount'])test(file+' queued autosave '+(change==='unmount'?'survives unmount in the same draft':'cannot cross '+change),async()=>{
  const s=screen(`app/(reporter)/${file}.tsx`,file==='report-supplement'?{api:voluntarySupplementReads('fixture-report')}:{});
  s.h.login();
  await s.reporter.useReporterStore.getState().savePendingDraft(cameraDraftFixture({...input,...(file==='report-supplement'?{targetReportId:'fixture-report',ifMatch:'v1'}:{})}));
  s.render();await s.flush();
  const before=JSON.stringify([...s.h.rows]);
  s.input(file==='report'?'Mô tả hiện trạng':'Nội dung bổ sung','late private edit');
  if(change==='environment')s.h.client.defaults.baseURL='other-env';
  else if(change==='unmount')s.unmount();
  else if(change==='logout')s.h.logout();
  else if(change==='aba'){s.h.login('REPORTER','other');s.h.login();}
  else if(change==='session')s.h.changeAuth({status:'AUTHENTICATED',token:s.h.jwt('actor','different-session'),user:{id:'actor',role_code:'REPORTER'}});
  else s.h.login('REPORTER','other');
  // Drain the old continuation before a new render can reset its local state.
  await new Promise(r=>setImmediate(r));
  if(change==='unmount'){
    const oldRows=new Map(JSON.parse(before));assert.deepEqual([...s.h.rows.keys()],[...oldRows.keys()]);
    const changed=[...s.h.rows].filter(([key,row])=>JSON.stringify(row)!==JSON.stringify(oldRows.get(key)));assert.equal(changed.length,1);
    const saved=JSON.parse(changed[0][1].payload),previous=JSON.parse(oldRows.get(changed[0][0]).payload);
    assert.equal(saved.description,'late private edit');assert.equal(saved.id,previous.id);assert.equal(saved.commandKey,previous.commandKey);
    assert.deepEqual(saved.provenance,previous.provenance);assert.deepEqual(saved.photos,previous.photos);assert.equal(saved.targetReportId,previous.targetReportId);
  }else assert.equal(JSON.stringify([...s.h.rows]),before);
  assert.equal(s.h.calls.some(c=>c[0]==='report'||c[0]==='supplement'),false);
  if(change!=='unmount'){s.render();assert.doesNotMatch(JSON.stringify(s.nodes()),/late private edit|Private fixture from guest A/);s.unmount();}
});

for(const change of ['actor','environment','unmount'])test('supplement late GET readback does not populate '+change+' UI',async()=>{
  let reads=0;
  const pending=deferred(),s=screen('app/(reporter)/report-supplement.tsx',{api:{getOwnReportReal:()=>++reads===1?pending.promise:Promise.reject({status:403})}});
  s.h.login();s.render();
  if(change==='actor')s.h.login('REPORTER','B');else if(change==='environment')s.h.client.defaults.baseURL='other-env';else s.unmount();
  pending.resolve({report:{id:'fixture-report',description:'Private server data A'},etag:'v1'});
  if(change!=='unmount'){s.render();await s.flush();assert.doesNotMatch(JSON.stringify(s.nodes()),/Private server data A/);s.unmount();}
  else await new Promise(r=>setImmediate(r));
});

for(const file of ['report','report-supplement'])for(const change of ['actor','environment','unmount'])test(file+' late camera capture is ignored after '+change,async()=>{
  const pending=deferred(),s=screen(`app/(reporter)/${file}.tsx`);s.h.login();
  s.render();await s.flush();
  const request=capturePhoto(s,'file://late-private.jpg',()=>pending.promise);
  await new Promise(r=>setImmediate(r));
  if(change==='actor')s.h.login('REPORTER','B');else if(change==='environment')s.h.client.defaults.baseURL='other-env';else s.unmount();
  const before=JSON.stringify([...s.h.rows]);
  pending.resolve({uri:'file://late-private.jpg'});await request;if(change!=='unmount')await s.flush();
  assert.equal(JSON.stringify([...s.h.rows]),before);
  if(change!=='unmount'){s.render();await s.flush();assert.doesNotMatch(JSON.stringify(s.nodes()),/late-private/);s.unmount();}
});

test('RPT-02 queue omits delete control with explanation and store retains row',async()=>{
  const s=screen('app/(reporter)/uploads.tsx');s.h.login();
  const queue=s.uploads.useUploadsStore;await queue.getState().hydrate();
  const id=await queue.getState().enqueuePhoto({uriLocal:'cache://fixture.jpg',fileName:'fixture.jpg',mediaType:'image/jpeg',sizeBytes:3,checksumSha256:'fixture-checksum'});
  s.render();await s.flush();
  const button=s.nodes().find(n=>n.props?.testID===`uploads-remove-${id}`);
  assert.equal(button,undefined);await s.tap('uploads-recovery-toggle');await s.flush();assert.match(JSON.stringify(s.nodes()),/Ảnh được giữ trên thiết bị/);
  const before=JSON.stringify(s.h.rows.get(id));await queue.getState().removeItem(id);assert.equal(JSON.stringify(s.h.rows.get(id)),before);
  s.unmount();
});

for(const source of ['camera'])for(const change of ['actor','session','environment','unmount'])test('legacy capture route redirects without acquiring media after '+change,async()=>{
  const pending=deferred(),s=screen('app/(reporter)/capture.tsx',{[source]:()=>pending.promise});
  s.h.login();s.render();await s.flush();
  const operation=s.tap(source==='camera'?'capture-take-photo':'capture-pick-photo');
  // Allow permission await to reach the deferred native picker.
  await new Promise(r=>setImmediate(r));
  if(change==='unmount')s.unmount();else if(change==='environment')s.h.client.defaults.baseURL='other-env';
  else if(change==='session')s.h.changeAuth({status:'AUTHENTICATED',token:s.h.jwt('actor','s2'),user:{id:'actor',role_code:'REPORTER'}});
  else s.h.login('REPORTER','B');
  pending.resolve({canceled:false,assets:[{uri:'cache://late-native.jpg',fileName:'private.jpg',mimeType:'image/jpeg'}]});await operation;
  assert.equal(s.h.rows.size,0);assert.equal(s.h.calls.length,0);
  assert.ok(s.nav.some(p=>p==='/(reporter)/report'));assert.equal(s.nodes().some(n=>n.props?.testID==='capture-pick-photo'),false);
  if(change!=='unmount'){s.render();await s.flush();assert.doesNotMatch(JSON.stringify(s.nodes()),/late-native|private.jpg/);s.unmount();}
});

for (const outcome of ['denied', 'exception', 'late-session', 'unmount']) {
  test('report camera GPS ' + outcome + ' never fabricates or leaks location', async () => {
    const subscription = deferred();
    let watches = 0, onLateFix, removed = 0;
    const s = screen('app/(reporter)/report.tsx', { gps: {
      Accuracy: { High: 1 },
      getForegroundPermissionsAsync: async () => ({ status: outcome === 'denied' ? 'denied' : 'granted' }),
      requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
      watchPositionAsync: async (_, onFix) => {
        watches++;
        if (outcome === 'exception') throw Error('fixture timeout');
        if (watches === 1) { onLateFix = onFix; return subscription.promise; }
        return { remove() {} };
      },
    } });
    try {
      s.h.login(); s.render(); await s.flush();
      await s.tap('add-photo'); await s.flush();
      assert.equal(watches, outcome === 'denied' ? 0 : 1);
      if (outcome === 'late-session' || outcome === 'unmount') {
        assert.equal(typeof onLateFix, 'function');
        if (outcome === 'late-session') { s.h.login('REPORTER', 'B'); s.render(); }
        else s.unmount();
        onLateFix({ timestamp: Date.now(), coords: { latitude: 10.12345, longitude: 106.12345, accuracy: 5 } });
        subscription.resolve({ remove() { removed++; } });
        await s.flush();
        assert.equal(removed, 1);
        assert.equal(s.h.rows.size, 0);
      }
      if (outcome !== 'unmount') {
        await s.tap('add-photo'); await s.flush();
        await capturePhoto(s); await s.flush();
        const draft = s.reporter.useReporterStore.getState().pendingDraft;
        assert.equal(draft.coords, null);
        assert.equal(draft.photos.length, 1);
        assert.equal(draft.photos[0].photoLocation, null);
        assert.equal(draft.photos[0].locationSource, 'UNKNOWN');
        assert.doesNotMatch(JSON.stringify([s.nodes(), ...s.h.rows]), /10\.12345|106\.12345/);
      }
      assert.equal(s.h.calls.length, 0);
    } finally { if (outcome !== 'unmount') s.unmount(); }
  });
}

test('uploads render hides old environment rows before hydration effect finishes',async()=>{
  const s=screen('app/(reporter)/uploads.tsx');s.h.login();await s.uploads.useUploadsStore.getState().hydrate();
  await s.uploads.useUploadsStore.getState().enqueuePhoto({uriLocal:'cache://private.jpg',fileName:'private-old-env.jpg',mediaType:'image/jpeg',sizeBytes:3,checksumSha256:'fixture'});
  s.h.client.defaults.baseURL='other-env';s.render();
  assert.doesNotMatch(JSON.stringify(s.nodes()),/private-old-env.jpg/);await s.flush();s.unmount();
});
