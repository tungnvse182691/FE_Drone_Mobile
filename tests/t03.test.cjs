const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {QueryClient,InfiniteQueryObserver}=require('@tanstack/react-query');
const {loadPreviewModule,previewFiles,previewTransport}=require('./helpers/reporter-preview-files.cjs');
function harness(){
  const {files,modified:previewModified,modules}=previewFiles();
  const calls=[];let respond=async()=>({data:{items:[],nextCursor:null},headers:{}});
  const {apiClient,fetch,fetchCalls}=previewTransport((...args)=>respond(...args),calls);
  modules['expo/fetch']={fetch};
  modules['./client']={apiClient,bareClient:{}};
  modules['./evidencePreviewFiles']=loadPreviewModule('evidencePreviewFiles',modules);
  modules['./evidencePreviewTransport']=loadPreviewModule('evidencePreviewTransport',modules);
  const module={exports:{}};
  const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/api/reporterApi.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js,{module,exports:module.exports,Uint8Array,ArrayBuffer,AbortController,TextDecoder,require:name=>{
    if(name in modules)return modules[name];
    if(name==='axios')return require('axios');
    if(name==='./problemDetails')return {parseProblemDetails:()=>({})};
    if(name==='./reporterOtp')return {};
    if(name==='./authRateLimit')return require('./helpers/roadfe-screen.cjs').harness().load('src/api/authRateLimit.ts');
    throw Error(name);
  }});
  return {api:module.exports,calls,files,modified: previewModified,modules,fetchCalls,respond:fn=>{respond=fn;}};
}
test('T03 retains only authorized versioned private bytes and discards them on authority loss',async()=>{
  const h=harness(), bytes=Uint8Array.of(1,2,3);
  const checksumSha256=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const scope=JSON.stringify(['actor-a','session-a']), source={scope,fileId:'file',fileVersion:'version'};
  let auth={token:scope,user:{id:'actor-a'}}, notify, reads=0, status='VERIFIED';
  const restartCache = () => loadPreviewModule('reporterEvidencePreview',{
    ...h.modules,
    './evidencePreviewFiles': loadPreviewModule('evidencePreviewFiles', h.modules, { setTimeout() {}, clearTimeout() {} }),
    '../store/auth':{useAuthStore:{getState:()=>auth,subscribe:fn=>{notify=fn;}}},
    './authApi':{passwordSessionIdentity:token=>token},
    './client':{apiClient:{defaults:{baseURL:'qa'}}},
    './reporterApi':h.api,
    './uploads':{
      isReporterSession:state=>!!state.token,
      getReporterFileMetadata:async()=>{reads++;return {id:source.fileId,version:source.fileVersion,status,mediaType:'image/jpeg',sizeBytes:bytes.length,checksumSha256};},
      sha256HexOfBytes:async value=>require('node:crypto').createHash('sha256').update(value).digest('hex'),
    },
  });
  h.respond(async path=>path==='/reports/r' ? {data:{id:'r',version:'AAAAAAAAAAE=',evidence:[{id:'e',...source}]},headers:{etag:'"AAAAAAAAAAE="'}} :
    {status:200,data:bytes.buffer,headers:{'content-type':'image/jpeg'}});
  let cache = restartCache();
  const open=()=>cache.openPrivateReportPreview('r','e',source);
  const first=await open();
  assert.match(first.uri, /\/reporter-retained-v1-/);
  cache = restartCache();
  const second=await open();second.release();
  assert.equal(second.uri,first.uri);
  assert.equal(h.fetchCalls.length,1);
  assert.equal(reads,1);
  status='PENDING';
  await assert.rejects(open(),/reporter_preview_access/);
  assert.equal(h.files.size,0);
  assert.equal(h.fetchCalls.length,1);
  status='VERIFIED';
  const corrupt = await open();
  h.files.set(corrupt.uri, Buffer.from([3, 2, 1]));
  const repaired = await open();
  assert.notEqual(repaired.uri, corrupt.uri);
  assert.equal(h.files.has(corrupt.uri), false);
  h.modified.set(repaired.uri, Date.now() - 11 * 60_000);
  const last=await open();last.release();
  assert.notEqual(last.uri, repaired.uri);
  assert.equal(h.files.has(repaired.uri), false);
  assert.equal(h.fetchCalls.length,4);
  auth={token:JSON.stringify(['actor-b','session-b']),user:{id:'actor-b'}};notify();
  await assert.rejects(open(),/reporter_preview_cancelled/);
  assert.equal(h.files.size,0);
});
test('T03 list sends opaque cursor, page size and cancellation signal',async()=>{
  const h=harness(),signal=new AbortController().signal;
  await h.api.listMyReportsReal({cursor:'opaque+/=',pageSize:20,signal});
  assert.equal(h.calls[0][0],'/reports');assert.equal(h.calls[0][1].params.cursor,'opaque+/=');assert.equal(h.calls[0][1].signal,signal);
});
test('T03 uses the enrolled app-private original only after both current permissions and checksum match', async () => {
  const h = harness(), bytes = Uint8Array.of(1, 2, 3);
  const mediaType = 'image/jpeg', fileId = 'file', fileVersion = 'version';
  const checksumSha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const scope = JSON.stringify(['actor-a', 'session-a']);
  const auth = { token: scope, user: { id: 'actor-a' } };
  const fileName = '320d4411-abcd-4333-aabc-8841e1b63c4e.jpg';
  const localPreview = { uri: 'file:///private/documents/reporter-photos-v1/' + fileName,
    fileName, mediaType, sizeBytes: bytes.length, checksumSha256 };
  const { File, Paths } = h.modules['expo-file-system'];
  h.files.set(localPreview.uri, Buffer.from(bytes));
  const cache = loadPreviewModule('reporterEvidencePreview', {
    ...h.modules,
    'expo-file-system': {
      File: class extends File {
        constructor(...segments) { super(segments.join('/')); }
      },
      Paths: { ...Paths, document: 'file:///private/documents' },
    },
    '../store/auth': { useAuthStore: { getState: () => auth, subscribe() {} } },
    './authApi': { passwordSessionIdentity: token => token },
    './client': { apiClient: { defaults: { baseURL: 'qa' } } },
    './reporterApi': h.api,
    './uploads': {
      isReporterSession: () => true,
      getReporterFileMetadata: async () => ({ id: fileId, status: 'VERIFIED', version: fileVersion, mediaType, sizeBytes: bytes.length, checksumSha256 }),
      sha256HexOfBytes: async value => require('node:crypto').createHash('sha256').update(value).digest('hex'),
    },
  });
  let allowed = true;
  h.respond(async path => path === '/reports/r' ?
    { data: { id: 'r', version: 'AAAAAAAAAAE=', evidence: allowed ? [{ id: 'e', fileId, fileVersion }] : [] }, headers: {etag:'"AAAAAAAAAAE="'} } :
    { status: 200, data: bytes.buffer, headers: { 'content-type': mediaType } });
  const open = () => cache.openPrivateReportPreview('r', 'e', { scope, fileId, fileVersion, localPreview });
  const local = await open();
  assert.equal(local.uri, localPreview.uri);
  local.release();
  assert.equal(h.fetchCalls.length, 0);
  allowed = false;
  await assert.rejects(open(), /reporter_preview_access/);
  assert.equal(h.fetchCalls.length, 0);
  allowed = true;
  h.files.set(localPreview.uri, Buffer.from([4, 5, 6]));
  const remote = await open();
  assert.notEqual(remote.uri, localPreview.uri);
  assert.equal(h.fetchCalls.length, 1);
  remote.discard();
  assert.deepEqual(h.files.get(localPreview.uri), Buffer.from([4, 5, 6]));
});
test('T03 pagination loads second page, deduplicates IDs, refreshes and isolates sessions',async()=>{
  const h=harness();let revision=1;
  h.respond(async(_,{params})=>({data:params.cursor?{items:[{id:'b'},{id:'a'}],nextCursor:null}:{items:[{id:'a',revision}],nextCursor:'page2'}}));
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  const observer=new InfiniteQueryObserver(client,h.api.reporterReportsOptions('actor-a/session-1'));
  const unsubscribe=observer.subscribe(()=>{});
  await observer.refetch();await observer.fetchNextPage();
  assert.deepEqual(Array.from(h.api.reportItemsFromPages(observer.getCurrentResult().data.pages),r=>r.id),['a','b']);
  assert.equal(observer.getCurrentResult().hasNextPage,false);
  revision=2;await observer.refetch();assert.equal(observer.getCurrentResult().data.pages[0].items[0].revision,2);
  observer.setOptions({...h.api.reporterReportsOptions('actor-b/session-2'),enabled:false});
  assert.equal(observer.getCurrentResult().data,undefined);unsubscribe();client.clear();
});
test('T03 repeated cursor fails closed instead of offering an endless next page',()=>{
  const {api}=harness(),opts=api.reporterReportsOptions('scope');
  assert.equal(opts.getNextPageParam({items:[],nextCursor:'same'},[], 'same',['same']),undefined);
});
test('T03 API217 preserves actual ETag and cancellation signal',async()=>{
  const h=harness(),signal=new AbortController().signal;
  h.respond(async()=>({data:{id:'report',version:'AAAAAAAAAAE='},headers:{etag:'"AAAAAAAAAAE="'}}));
  const result=await h.api.getOwnReportReal('report',signal);
  assert.equal(result.etag,'"AAAAAAAAAAE="');assert.equal(h.calls[0][1].signal,signal);
});
test('T03 API218 downloads binary through authenticated client, never a public URL',async()=>{
  const h=harness(),signal=new AbortController().signal;
  const bytes=Uint8Array.from([137,80,78,71,13,10,26,10]);
  h.respond(async()=>({status:200,data:bytes.buffer,headers:{'content-type':'image/png'}}));
  const preview=await h.api.downloadReportEvidenceReal('r','e',signal);
  assert.match(preview.uri,/^file:\/\/\/private\/cache\/reporter-preview-.*\.png$/);
  assert.deepEqual(h.files.get(preview.uri),Buffer.from(bytes));
  preview.release();preview.release();assert.equal(h.files.size,0);
  assert.equal(h.calls[0][0],'/reports/r/evidence/e/download');assert.equal(typeof h.calls[0][1].adapter,'function');assert.equal(h.calls[0][1].signal,signal);
});
test('T03 scoped binary transport forwards client auth and refuses redirects',async()=>{
  const h=harness();
  h.respond(async()=>({status:200,data:Uint8Array.of(1).buffer,headers:{'content-type':'image/jpeg'}}));
  const preview=await h.api.downloadReportEvidenceReal('r','e');
  const [{url,init}]=h.fetchCalls;
  assert.equal(url,'https://roadguard.example/api/v1/reports/r/evidence/e/download');
  assert.equal(init.headers.Authorization,'Bearer test-token');
  assert.equal(init.redirect,'error');
  assert.equal(init.credentials,'omit');
  preview.release();
});
test('T03 preview leaves ProblemDetails available to the API-client interceptors',async()=>{
  const h=harness();
  const problem={code:'SESSION_ENDED',retryable:false};
  h.respond(async()=>({status:401,data:problem,headers:{'content-type':'application/problem+json'}}));
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e'),error=>{
    assert.equal(error.response.status,401);
    assert.equal(error.response.data.code,problem.code);
    assert.equal(error.response.data.retryable,false);
    return true;
  });
  assert.equal(h.files.size,0);
});
test('T03 preview discards a stream that ends short of its declared size',async()=>{
  const h=harness();
  h.respond(async()=>({status:200,data:Uint8Array.of(1,2).buffer,headers:{'content-type':'image/jpeg','content-length':'3'}}));
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e'),/incomplete/);
  assert.equal(h.files.size,0);
});
test('T03 progress reports measured bytes only with a usable content length',async()=>{
  const h=harness();
  const downloadWithLength=async length=>{
    const progress=[];
    h.respond(async()=>({status:200,body:new ReadableStream({start(controller){
      controller.enqueue(Uint8Array.of(1,2)); controller.enqueue(Uint8Array.of(3,4)); controller.close();
    }}),headers:{'content-type':'image/png',...(length ? {'content-length':length} : {})}}));
    const preview=await h.api.downloadReportEvidenceReal('r','e',undefined,percent=>progress.push(percent));
    assert.deepEqual(h.files.get(preview.uri),Buffer.from([1,2,3,4]));
    preview.release();
    return progress;
  };
  assert.deepEqual(await downloadWithLength('4'),[50]);
  assert.deepEqual(await downloadWithLength(),[]);
});
test('T03 cancelled response cannot write a preview file',async()=>{
  const h=harness(),controller=new AbortController();
  h.respond(async()=>{
    controller.abort();
    return {status:200,data:Uint8Array.from([1]).buffer,headers:{'content-type':'image/png'}};
  });
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e',controller.signal),/cancelled/);
  assert.equal(h.files.size,0);
});
test('T03 private preview exposes its URI only after a slow write completes', async () => {
  const h = harness();
  const bytes = Uint8Array.from([1, 2]);
  h.respond(async () => ({ status: 200, data: bytes.buffer, headers: { 'content-type': 'image/jpeg' } }));
  const { File } = h.modules['expo-file-system'];
  const write = File.prototype.write;
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  File.prototype.write = async function (content) {
    started.resolve(this.uri);
    await finish.promise;
    await write.call(this, content);
  };

  let settled = false;
  const pending = h.api.downloadReportEvidenceReal('r', 'e');
  void pending.then(() => { settled = true; }, () => { settled = true; });
  const uri = await started.promise;
  await new Promise(setImmediate);
  const beforeFinish = { settled, size: h.files.get(uri)?.length };
  finish.resolve();
  const preview = await pending;

  assert.deepEqual(beforeFinish, { settled: false, size: 0 });
  assert.equal(preview.uri, uri);
  assert.deepEqual(h.files.get(uri), Buffer.from(bytes));
  preview.release();
  assert.equal(h.files.size, 0);
});
test('T03 rejected native write removes its partial preview and preserves other previews', async () => {
  const h = harness();
  h.respond(async () => ({ status: 200, data: Uint8Array.from([1, 2]).buffer, headers: { 'content-type': 'image/jpeg' } }));
  const first = await h.api.downloadReportEvidenceReal('r', 'e');
  const { File } = h.modules['expo-file-system'];
  const write = File.prototype.write;
  const failure = new Error('native write failed');
  File.prototype.write = async function (bytes) {
    await write.call(this, bytes.subarray(0, 1));
    throw failure;
  };

  await assert.rejects(h.api.downloadReportEvidenceReal('r', 'e'), error => error === failure);
  assert.deepEqual([...h.files.keys()], [first.uri]);
  first.release();
});
test('T03 cancel during native write releases the file after the write settles', async () => {
  const h = harness(), controller = new AbortController();
  h.respond(async () => ({ status: 200, data: Uint8Array.from([1]).buffer, headers: { 'content-type': 'image/png' } }));
  const { File } = h.modules['expo-file-system'];
  const write = File.prototype.write;
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  File.prototype.write = async function (bytes) {
    started.resolve(this.uri);
    await finish.promise;
    await write.call(this, bytes);
  };

  const cancelled = assert.rejects(h.api.downloadReportEvidenceReal('r', 'e', controller.signal), /cancelled/);
  const uri = await started.promise;
  controller.abort();
  const sizeDuringWrite = h.files.get(uri)?.length;
  finish.resolve();

  await cancelled;
  assert.equal(sizeDuringWrite, 0);
  assert.equal(h.files.size, 0);
});
test('T03 short native write removes only the incomplete preview',async()=>{
  const h=harness();
  h.respond(async()=>({status:200,data:Uint8Array.from([1,2]).buffer,headers:{'content-type':'image/jpeg'}}));
  const first=await h.api.downloadReportEvidenceReal('r','e');
  const {File}=h.modules['expo-file-system'];
  const write=File.prototype.write;
  File.prototype.write=function(bytes){return write.call(this,bytes.subarray(0,1));};
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e'),/incomplete/);
  assert.deepEqual([...h.files.keys()],[first.uri]);first.release();
});
for(const type of ['text/html','image/svg+xml','application/json'])test('T03 rejects unexpected private media '+type,async()=>{
  const h=harness();h.respond(async()=>({status:200,data:new Uint8Array([1]).buffer,headers:{'content-type':type}}));
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e'),/media/);
});
for(const status of [401,403,404,409,412,503])test('T03 private read error '+status+' remains an error',async()=>{
  const h=harness(),error={response:{status}};h.respond(async()=>{throw error;});
  await assert.rejects(h.api.downloadReportEvidenceReal('r','e'),e=>e===error);
  await assert.rejects(h.api.listMyReportsReal(),e=>e===error);
  await assert.rejects(h.api.getOwnReportReal('r'),e=>e===error);
});

// Execute production screen logic with deterministic UI/query boundaries. Not native rendering.
test('Reporter home and track summarize descriptions while detail retains them',()=>{
 for(const file of ['home','track']){
 const home=screenHarness(`app/(reporter)/${file}.tsx`);
 {
  const summary=home.nodes().find(n=>n?.type==='Text'&&n.props.children.includes('real report'));
  assert.ok(summary);assert.equal(summary.props.numberOfLines,2);
 }
 assert.ok(home.nodes().includes(' ảnh hiện trường'));
 }
 const detail=screenHarness('app/(reporter)/report-detail.tsx');
 const description=detail.nodes().find(n=>typeof n?.type==='function'&&n.type.name==='ExpandableDescription');
 assert.equal(description.props.value,'real report');detail.render(description.type,{value:description.props.value});assert.ok(detail.nodes().includes('real report'));
});
test('Reporter profile does not display raw server account status codes',()=>{
 const s=screenHarness('app/(reporter)/profile.tsx',{profile:{data:{userId:'a',displayName:'Test',email:'qa@example.test',status:'INTERNAL_STATUS'}}});s.render();
 const visible=s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
 assert.doesNotMatch(visible,/INTERNAL_STATUS/);assert.match(visible,/Tài khoản chưa ở trạng thái hoạt động/);
});

test('Reporter lists and detail do not present generated report ID codes to residents',()=>{
 for(const file of ['home','track','report-detail']){
  const s=screenHarness(`app/(reporter)/${file}.tsx`);s.render();
  const visible=s.nodes().filter(n=>n.type==='Text'||n.props?.accessibilityLabel).map(n=>JSON.stringify(n.type==='Text'?n.props.children:n.props.accessibilityLabel)).join(' ');
  assert.doesNotMatch(visible,/REPORT-r|\["Mã ","r"\]/);
 }
});

function screenHarness(file,overrides={}){
  let slots=[],index=0,tree;const focus=[],configs=[],actions=[];
  const jwt='fixture.'+Buffer.from(JSON.stringify({sub:'a',sid:'s1'})).toString('base64url')+'.signature';
  const state={user:{id:'a',role_code:'REPORTER',phone_or_email:'stale@example.test',full_name:'Stale Name'},token:jwt,status:'AUTHENTICATED',...overrides.auth};
  const report={id:'r',version:'v',createdAt:'2026-10-27T00:00:00Z',description:'real report',routingStatus:'ASSIGNED',evidence:[{id:'e',fileId:'f',supplementId:null}],supplements:[],publicUpdates:[]};
  const result={data:{pages:[{items:[report],nextCursor:null}]},isPending:false,isFetching:false,isFetchingNextPage:false,isError:false,hasNextPage:false,
    refetch:async()=>{actions.push('refresh');},fetchNextPage:async()=>{actions.push('more');},...overrides.result};
  const profile={userId:'a',roleCode:'REPORTER',displayName:'Server Name',email:'server@example.test',status:'ACTIVE'};
  const react={createElement:(type,props,...children)=>({type,props:{...props,children}}),
    useState:initial=>{const i=index++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>{slots[i]=v;}];},
    useRef:initial=>{const i=index++;return slots[i]??=( {current:initial} );},useCallback:fn=>fn};
  const auth=selector=>selector(state);
  const stubs={react,
    'react-native':{Platform:{select:o=>o.default},StyleSheet:{create:o=>o},Text:'Text',View:'View',Image:'Image',Pressable:'Pressable',ScrollView:'ScrollView',Alert:{alert(){}}},
    'expo-router':{useRouter:()=>({push(){},replace(){}}),useLocalSearchParams:()=>({reportId:'r'}),useFocusEffect:fn=>focus.push(fn)},
    '@tanstack/react-query':{useInfiniteQuery:config=>{configs.push(config);return result;},useQuery:config=>{
      configs.push(config);if(config.queryKey[0]==='reporter-profile')return {...result,data:profile,...overrides.profile};
      if(config.queryKey[0]==='reporter-detail')return {...result,data:{report},...overrides.detail};
      return {...result,data:'data:image/png;base64,fixture',...overrides.image};
    }},
  };
  function load(relative){
    const module={exports:{}};let source=fs.readFileSync(path.join(__dirname,'..',relative),'utf8');
    if(relative.endsWith('report-detail.tsx'))source+='\nexport { EvidencePreview };';
    const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
    vm.runInNewContext(js,{module,exports:module.exports,require:name=>{
      if(name in stubs)return stubs[name];
      if(name.endsWith('/api/reporterProgress'))return load('src/api/reporterProgress.ts');
      if(name.endsWith('/store/reporterRecovery'))return {listHistoricalReporterCommands:async()=>[],checkHistoricalReporterCommand:async()=>({status:'BE_RECEIPT_REQUIRED'})};
      if(name.endsWith('/reporter/logoutTransition'))return {useReporterLogout:select=>select({leaving:false})};
      if(name.endsWith('/store/auth'))return {useAuthStore:auth};
      if(name.endsWith('/store/reporter'))return {useReporterStore:selector=>selector({clearSession(){}}),useReporterDraftScope:()=>({key:'scope',capture:()=>()=>true})};
      if(name.endsWith('/api/authApi'))return {passwordSessionIdentity:token=>token?JSON.stringify(JSON.parse(Buffer.from(token.split('.')[1],'base64url'))):null,fetchProfile:async()=>overrides.wireProfile??profile};
      if(name.endsWith('/api/uploads'))return {isReporterSession:s=>s.user?.role_code==='REPORTER'&&!!s.token&&['AUTHENTICATED','REFRESHING'].includes(s.status)};
      if(name.endsWith('/api/reporterApi'))return {reporterReportsOptions:scope=>({queryKey:['reporter-reports',scope]}),reportItemsFromPages:pages=>pages?.flatMap(p=>p.items)??[],canShowReportPages:q=>!q.isError||(q.isFetchNextPageError&&q.error?.response?.status===503),getOwnReportReal(){},downloadReportEvidenceReal(){}};
      if(name.endsWith('/api/report-display-code'))return load('src/api/report-display-code.ts');
      if(name.endsWith('/utils/display-code'))return load('src/utils/display-code.ts');
      if(name.endsWith('/design-tokens'))return load('src/design-tokens.ts');
      if(name.endsWith('/Button'))return {Button:'Button'};
      if(name.endsWith('/EmptyState'))return {EmptyState:'EmptyState'};
      if(name==='@expo/vector-icons')return {MaterialIcons:'Icon'};
      return new Proxy({},{get:(_,key)=>key});
    }},{filename:relative});return module.exports;
  }
  const module=load(file);
  const render=(component=module.default,props={})=>{index=0;configs.length=0;tree=component(props);return tree;};render();
  function nodes(node=tree){if(!node)return [];if(Array.isArray(node))return node.flatMap(n=>nodes(n));if(typeof node!=='object')return [node];return [node,...nodes(node.props?.children)];}
  return {module,render,nodes,configs,focus,actions,state};
}
for(const file of ['home','track','profile','report-detail'])test('T03 '+file+' never reads with restored user and no session',()=>{
  const h=screenHarness('app/(reporter)/'+file+'.tsx',{auth:{token:null,status:'SIGNED_OUT'}});
  assert.ok(h.configs.length);assert.ok(h.configs.every(c=>c.enabled===false));assert.ok(!h.nodes().includes('real report'));
});
test('T03 profile displays server identity and no fabricated OTP claim or total count',()=>{
  const h=screenHarness('app/(reporter)/profile.tsx');const text=h.nodes().filter(x=>typeof x==='string').join(' ');
  assert.match(text,/Server Name/);assert.match(text,/server@example.test/);assert.doesNotMatch(text,/Stale Name|stale@example.test|đã xác thực OTP/);assert.match(text,/Phản ánh đã tải/);assert.doesNotMatch(text,/không phải tổng toàn bộ lịch sử|Đăng xuất sẽ đóng phiên/);
});
test('T03 profile rejects a response for a different owner',async()=>{
  const h=screenHarness('app/(reporter)/profile.tsx',{wireProfile:{userId:'b',roleCode:'REPORTER'}});
  const config=h.configs.find(c=>c.queryKey[0]==='reporter-profile');await assert.rejects(config.queryFn({signal:new AbortController().signal}),/identity/);
});
for(const file of ['home','track'])test('T03 '+file+' exposes load-more and focus refresh; error is not empty success',async()=>{
  const h=screenHarness('app/(reporter)/'+file+'.tsx',{result:{hasNextPage:true}});
  const button=h.nodes().find(n=>n?.props?.title==='Tải thêm phản ánh');assert.ok(button);await button.props.onPress();assert.ok(h.actions.includes('more'));
  h.focus.forEach(f=>f());assert.ok(h.actions.includes('refresh'));
  const failed=screenHarness('app/(reporter)/'+file+'.tsx',{result:{isError:true,data:undefined}});
  assert.ok(!failed.nodes().some(n=>n?.type==='EmptyState'));assert.ok(!failed.nodes().includes('real report'));
});
test('T03 detail hides data and supplement after denied ownership refresh',()=>{
  const h=screenHarness('app/(reporter)/report-detail.tsx',{detail:{isError:true}});
  assert.ok(!h.nodes().includes('real report'));assert.ok(!h.nodes().some(n=>n?.props?.title==='Bổ sung thông tin'));
});

test('T03 next-page transport error retains partial data; auth and changed-session errors fail closed',async()=>{
  const h=harness();let fail=false;
  h.respond(async()=>{if(fail)throw {response:{status:503}};return {data:{items:[{id:'first'}],nextCursor:'next'}};});
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  const observer=new InfiniteQueryObserver(client,h.api.reporterReportsOptions('actor-a/session'));
  const unsubscribe=observer.subscribe(()=>{});await observer.refetch();fail=true;await observer.fetchNextPage();
  const result=observer.getCurrentResult();assert.equal(result.isError,true);assert.equal(result.isFetchNextPageError,true);
  assert.equal(h.api.canShowReportPages(result),true);assert.equal(result.data.pages[0].items[0].id,'first');
  for(const status of [401,403,404])assert.equal(h.api.canShowReportPages({...result,error:{response:{status}}}),false);
  assert.equal(h.api.canShowReportPages({...result,error:{code:'auth_session_changed'}}),false);
  assert.equal(h.api.canShowReportPages({...result,isFetchNextPageError:false}),false);
  unsubscribe();client.clear();
});

for(const file of ['home','track','profile'])test('T03 '+file+' keeps loaded reports/counters on transient load-more failure',()=>{
  const h=screenHarness('app/(reporter)/'+file+'.tsx',{result:{isError:true,isFetchNextPageError:true,error:{response:{status:503}},hasNextPage:true}});
  const text=h.nodes().filter(n=>typeof n==='string').join(' ');assert.match(text,/đã tải/);
  if(file!=='profile')assert.ok(h.nodes().includes(' ảnh hiện trường'));
  else assert.ok(!h.nodes().includes('—'));
});

test('T03 report rowversion must match the strong ETag and requested report',async()=>{
  const h=harness();
  for(const [id,etag] of [['other','"AAAAAAAAAAE="'],['r','W/"AAAAAAAAAAE="'],['r','"AAAAAAAAAAI="']]) {
    h.respond(async()=>({data:{id,version:'AAAAAAAAAAE='},headers:{etag}}));
    await assert.rejects(h.api.getOwnReportReal('r'),e=>e.code==='source_not_ready');
  }
  h.respond(async()=>({data:{id:'r',version:'AAAAAAAAAAE='},headers:{}}));
  await assert.rejects(h.api.getOwnReportReal('r'),e=>e.code==='source_not_ready');
});
test('T03 report commands verify status, evidence receipt, report identity and rowversion advancement',async()=>{
  const h=harness(),id='ae36c62a-67d0-4e70-94d7-72682f5d303d',evidenceId='ee36c62a-67d0-4e70-94d7-72682f5d303d';
  const body={description:'fixture',evidence:[{fileId:'file'}]};
  const data={id,version:'AAAAAAAAAAI=',description:'fixture',evidenceIds:[evidenceId],evidence:[],supplements:[]};
  let response={status:201,data,headers:{etag:'"AAAAAAAAAAI="'}};
  h.modules['./client'].apiClient.post=async()=>response;
  assert.equal((await h.api.submitReportReal(body,'key')).report.id,id);
  response={...response,status:200};
  await assert.rejects(h.api.submitReportReal(body,'key'),e=>e.code==='source_not_ready');
  await assert.rejects(h.api.submitReportSupplementReal(id,body,'key','"AAAAAAAAAAI="'),e=>e.code==='source_not_ready');
  assert.equal((await h.api.submitReportSupplementReal(id,body,'key','"AAAAAAAAAAE="')).report.id,id);
  response={...response,status:201,data:{...data,evidenceIds:[]}};
  await assert.rejects(h.api.submitReportReal(body,'key'),e=>e.code==='source_not_ready');
});
