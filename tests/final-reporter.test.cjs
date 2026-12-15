const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {loadPreviewModule,previewFiles,previewTransport}=require('./helpers/reporter-preview-files.cjs');
const reportId='10000000-0000-4000-8000-000000000001',publicationId='20000000-0000-4000-8000-000000000001',evidenceId='30000000-0000-4000-8000-000000000001';
const report=()=>({id:reportId,publicUpdates:[{id:publicationId,evidenceIds:[evidenceId]}]});
function harness(){
  const {files,modules}=previewFiles();
  const calls=[];let respond=async()=>({status:200,data:Uint8Array.from([137,80,78,71]).buffer,headers:{'content-type':'image/png'}});
  const {apiClient,fetch,fetchCalls}=previewTransport((...args)=>respond(...args),calls);
  modules['expo/fetch']={fetch};
  modules['./client']={apiClient,bareClient:{get(){throw Error('anonymous_forbidden');}}};
  modules['./evidencePreviewFiles']=loadPreviewModule('evidencePreviewFiles',modules);
  modules['./evidencePreviewTransport']=loadPreviewModule('evidencePreviewTransport',modules);
  modules['./mobileR4Contract']=loadPreviewModule('mobileR4Contract',modules);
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
  return {api:module.exports,calls,files,modules,fetchCalls,respond:fn=>respond=fn};
}
test('G5 API210 uses authenticated recipient publication path, cancellation and no-store',async()=>{
  const h=harness(),signal=new AbortController().signal;
  const preview=await h.api.downloadPublicationEvidenceReal(report(),publicationId,evidenceId,signal);
  assert.deepEqual(h.files.get(preview.uri),Buffer.from([137,80,78,71]));assert.equal(h.calls.length,1);
  preview.release();assert.equal(h.files.size,0);
  const [url,config]=h.calls[0];assert.equal(url,`/reporter-evidence/publications/${publicationId}/reports/${reportId}/evidence/${evidenceId}/content`);
  assert.equal(config.signal,signal);assert.equal(typeof config.adapter,'function');assert.equal(config.headers['Cache-Control'],'no-store');
});
for(const [name,source,pub,evidence] of [
  ['wrong publication',report(),'40000000-0000-4000-8000-000000000001',evidenceId],
  ['wrong evidence',report(),publicationId,'40000000-0000-4000-8000-000000000001'],
  ['withdrawn update',{id:reportId,publicUpdates:[]},publicationId,evidenceId],
  ['missing source',{id:reportId},publicationId,evidenceId],
  ['typed invalid parent',{...report(),id:'typed/id'},publicationId,evidenceId],
  ['empty parent',{...report(),id:'00000000-0000-0000-0000-000000000000'},publicationId,evidenceId],
])test('G5 blocks '+name+' before HTTP',async()=>{
  const h=harness();await assert.rejects(h.api.downloadPublicationEvidenceReal(source,pub,evidence),/publication_source/);assert.equal(h.calls.length,0);
});
for(const status of [401,403,404,409,503])test('G5 publication denied/unready '+status+' preserves server failure without private fallback',async()=>{
  const h=harness(),failure={response:{status,data:{code:'source_problem'}}};h.respond(async()=>{throw failure;});
  await assert.rejects(h.api.downloadPublicationEvidenceReal(report(),publicationId,evidenceId),e=>e===failure);assert.equal(h.calls.length,1);
});
for(const response of [
  {status:200,data:new Uint8Array([1]).buffer,headers:{'content-type':'text/html'}},
  {status:200,data:new ArrayBuffer(0),headers:{'content-type':'image/png'}},
  {status:200,data:new ArrayBuffer(20*1024*1024+1),headers:{'content-type':'image/png'}},
  {status:206,data:new Uint8Array([1]).buffer,headers:{'content-type':'image/jpeg'}},
])test('G5 publication rejects invalid media/status/size '+response.status+'/'+response.data.byteLength,async()=>{
  const h=harness();h.respond(async()=>response);await assert.rejects(h.api.downloadPublicationEvidenceReal(report(),publicationId,evidenceId),/media/);
});

function screenHarness(){
  let index=0,tree;const slots=[],configs=[],focus=[],calls=[];
  const state={user:{id:'actor-a'},token:'session-a',status:'AUTHENTICATED'};
  const source={...report(),createdAt:'2026-10-28T00:00:00Z',evidence:[],supplements:[]};
  let respond=async()=>({uri:'file:///private/cache/preview.png',release:()=>calls.push('release')});
  const react={createElement:(type,props,...children)=>({type,props:{...props,children}}),useCallback:fn=>fn,
    useRef:initial=>{const i=index++;return slots[i]??=( {current:initial} );},
    useState:initial=>{const i=index++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>slots[i]=v];}};
  const module={exports:{}};
  const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../app/(reporter)/report-detail.tsx'),'utf8')+'\nexport { EvidencePreview };',{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,AbortController,require:name=>{
    if(name==='react')return react;
    if(name.endsWith('/api/reporterR4Api'))return require('./helpers/roadfe-screen.cjs').harness().load('src/api/reporterR4Api.ts');
    if(name.endsWith('/api/reporterProgress')){
      const progress={exports:{}};
      const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/api/reporterProgress.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
      vm.runInNewContext(js,{module:progress,exports:progress.exports});return progress.exports;
    }
    if(name==='react-native')return {Platform:{select:o=>o.default},StyleSheet:{create:o=>o},View:'View',Text:'Text',Image:'Image',ScrollView:'ScrollView'};
    if(name==='expo-router')return {useRouter:()=>({push(){}}),useLocalSearchParams:()=>({reportId}),useFocusEffect:fn=>focus.push(fn)};
    if(name==='@tanstack/react-query')return {useQuery:config=>{configs.push(config);return {data:{report:source},isError:false,refetch:async()=>calls.push('refetch')};}};
    if(name.endsWith('/store/auth'))return {useAuthStore:fn=>fn(state)};
    if(name.endsWith('/api/authApi'))return {passwordSessionIdentity:token=>token};
    if(name.endsWith('/api/report-display-code'))return {reporterReportCode:id=>id};
    if(name.endsWith('/api/uploads'))return {isReporterSession:s=>s.status==='AUTHENTICATED'};
    if(name.endsWith('/api/reporterApi'))return {downloadPublicationEvidenceReal:async(...args)=>{calls.push(args);return respond(...args);}};
    if(name.endsWith('/utils/crewEvidencePreviewTrace'))return {createCrewEvidencePreviewTrace:()=>undefined};
    if(name.endsWith('/design-tokens'))return {colors:{},warmColors:{},reporterTerrain:{},radius:{},spacing:{},typography:{},warmTypography:{}};
    return new Proxy({},{get:(_,key)=>key});
  }});
  const render=(component=module.exports.default,props={})=>{index=0;configs.length=0;focus.length=0;tree=component(props);};
  const walk=n=>!n?[]:Array.isArray(n)?n.flatMap(x=>walk(x)):typeof n==='object'?[n,...walk(n.props?.children)]:[];
  return {render,nodes:()=>walk(tree),module:module.exports,configs,focus,calls,state,source,respond:fn=>{respond=fn;}};
}
test('G5 mounted update preview uses publication and evidence IDs from API217 DTO',()=>{
  const h=screenHarness();h.render();
  const preview=h.nodes().find(n=>typeof n.type==='function'&&n.type.name==='EvidencePreview');assert.ok(preview);
  assert.equal(preview.props.publication.id,publicationId);assert.equal(preview.props.publication.report,h.source);assert.equal(preview.props.evidenceId,evidenceId);
});
test('G5 publication preview requires opt-in and releases its private file on blur',async()=>{
  const h=screenHarness(),props={scope:'session-a',reportId,evidenceId,publication:{id:publicationId,report:h.source},viewer:{current:null}};
  h.render(h.module.EvidencePreview,props);const blur=h.focus[0]();
  assert.equal(h.calls.length,0);assert.ok(!h.nodes().some(n=>n.type==='Image'));
  await h.nodes().find(n=>n.props?.accessibilityLabel==='Xem ảnh được chia sẻ').props.onPress();h.render(h.module.EvidencePreview,props);
  assert.equal(h.nodes().find(n=>n.type==='Image').props.source.uri,'file:///private/cache/preview.png');
  assert.deepEqual(h.calls[0].slice(0,3),[h.source,publicationId,evidenceId]);assert.ok(h.calls[0][3] instanceof AbortSignal);
  blur();h.render(h.module.EvidencePreview,props);
  assert.equal(h.calls.at(-1),'release');assert.equal(h.nodes().some(n=>n.type==='Image'),false);
});
for (const leave of ['blur', 'account switch']) {
  test(`G5 ${leave} during a shared preview write leaves no image or cache file`, async () => {
    const h = screenHarness();
    const { api, files, modules } = harness();
    const { File } = modules['expo-file-system'];
    const write = File.prototype.write;
    const started = Promise.withResolvers(), finish = Promise.withResolvers();
    File.prototype.write = async function (bytes) {
      started.resolve(this.uri);
      await finish.promise;
      await write.call(this, bytes);
    };
    h.respond(api.downloadPublicationEvidenceReal);
    const viewer = { current: null };
    const render = () => h.render(h.module.EvidencePreview, {
      scope: h.state.token, reportId, evidenceId, publication: { id: publicationId, report: h.source }, viewer,
    });

    render();
    const blur = h.focus[0]();
    const pending = h.nodes().find(n => n.props?.accessibilityRole === 'button').props.onPress();
    const uri = await started.promise;
    if (leave === 'account switch') {
      h.state.user = { id: 'actor-b' };
      h.state.token = 'session-b';
    }
    blur();
    render();
    if (leave === 'account switch') h.focus[0]();
    const signal = h.calls[0][3];
    const sizeDuringWrite = files.get(uri)?.length;
    const hadImage = h.nodes().some(n => n.type === 'Image');
    finish.resolve();
    await pending;
    render();

    assert.equal(signal.aborted, true);
    assert.equal(sizeDuringWrite, 0);
    assert.equal(hadImage, false);
    assert.equal(h.nodes().some(n => n.type === 'Image'), false);
    assert.equal(files.size, 0);
  });
}
test('G5 mounted publication previews vanish with invalid session',()=>{
  const h=screenHarness();h.state.status='SIGNED_OUT';h.render();assert.equal(h.nodes().some(n=>typeof n.type==='function'&&n.type.name==='EvidencePreview'),false);
});
test('G5 late preview is released after session changes, and a denied retry leaves no image',async()=>{
  const h=screenHarness(),props={scope:'session-a',reportId,evidenceId,publication:{id:publicationId,report:h.source},viewer:{current:null}};
  const render=(scope='session-a')=>h.render(h.module.EvidencePreview,{...props,scope});
  const press=()=>h.nodes().find(n=>n.props?.accessibilityRole==='button').props.onPress();
  const renderImage=()=>h.nodes().some(n=>n.type==='Image');
  render();const blur=h.focus[0]();
  let resolve;
  h.respond(()=>new Promise(done=>{resolve=done;}));
  const pending=press();assert.equal(renderImage(),false);
  render('session-b');blur();h.focus[0]();assert.equal(h.calls[0][3].aborted,true);
  resolve({uri:'file:///private/cache/late.png',release:()=>h.calls.push('release-late')});await pending;
  assert.equal(h.calls.at(-1),'release-late');
  h.respond(async()=>{throw {response:{status:403}};});
  render('session-b');await press();render('session-b');
  assert.equal(renderImage(),false);assert.ok(h.nodes().some(n=>n.props?.accessibilityLabel==='Thử tải lại ảnh'));
});
