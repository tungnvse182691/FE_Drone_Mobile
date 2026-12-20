const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(fetch){const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneStorageTransfer.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports,require:n=>{assert.equal(n,'expo/fetch');return {fetch};},AbortController,setTimeout,clearTimeout});return mod.exports;}
test('Operator storage PUT preserves binary bytes without auth or JSON/base64 conversion',async()=>{
 const bytes=new Uint8Array([0,128,255]);let call;
 const api=load(async(...args)=>{call=args;return {ok:true,status:200,headers:{get:n=>n==='etag'?'"part-etag"':null}};});
 assert.equal(await api.putDroneStorageBytes('http://storage.test/part',bytes,'video/mp4'),'"part-etag"');
 assert.equal(call[1].body,bytes);assert.equal(call[1].method,'PUT');assert.deepEqual(Object.keys(call[1].headers),['Content-Type']);assert.equal(call[1].credentials,'omit');
});
test('Operator storage failures retain HTTP status without leaking signed URL or XML body',async()=>{
 const api=load(async()=>({ok:false,status:403,headers:{get:()=>null},text:async()=>'<secret-url/>'}));
 await assert.rejects(api.putDroneStorageBytes('http://storage.test/secret',new Uint8Array([1]),'video/mp4'),e=>e.response.status===403&&!e.message.includes('secret'));
 const noEtag=load(async()=>({ok:true,status:200,headers:{get:()=>null}}));
 await assert.rejects(noEtag.putDroneStorageBytes('http://storage.test',new Uint8Array([1]),'video/mp4'),/part_etag_missing/);
});

test('Operator storage forwards pause to fetch and blocks a pre-aborted PUT',async()=>{
 const controller=new AbortController();
 let calls=0, requestSignal;
 const api=load(async(_url,init)=>{
  calls++;
  requestSignal=init.signal;
  return new Promise((_resolve,reject)=>requestSignal.addEventListener('abort',()=>reject(Error('fetch aborted with private signed-url')),{once:true}));
 });
 const put=()=>api.putDroneStorageBytes('https://storage.test/part',new Uint8Array([1]),'video/mp4',controller.signal);
 const rejected=assert.rejects(put(),error=>error.message==='drone_upload_paused'&&!String(error).includes('signed-url'));
 assert.equal(requestSignal.aborted,false);
 controller.abort();
 await rejected;
 assert.equal(requestSignal.aborted,true);
 await assert.rejects(put(),/drone_upload_paused/);
 assert.equal(calls,1);
});

function errorResponse(xml,status=403){let reads=0,cancelled=0;const chunks=[Buffer.from(xml)];return {response:{ok:false,status,headers:{get:()=>null},body:{getReader:()=>({read:async()=>{reads++;return chunks.length?{done:false,value:chunks.shift()}:{done:true};},cancel:async()=>{cancelled++;},releaseLock:()=>{}})}},counts:()=>({reads,cancelled})};}
test('Operator retains only allowlisted storage code, never raw diagnostics or credentials',async()=>{
 for(const code of ['AccessDenied','SignatureDoesNotMatch','RequestExpired','ExpiredToken','RequestTimeTooSkewed','NoSuchUpload']){
  const f=errorResponse(`<Error><Code>${code}</Code><Message>secret credential</Message><Resource>signed-url</Resource></Error>`);
  await assert.rejects(load(async()=>f.response).putDroneStorageBytes('https://storage/secret',new Uint8Array([1]),'video/mp4'),e=>{
   assert.equal(e.storageCode,code);assert.equal(e.response.status,403);
   assert.ok(!JSON.stringify(e).match(/secret|credential|signed-url/));return true;
  });
 }
});
test('Operator bounds storage diagnostics and rejects unknown, duplicate or malformed codes',async()=>{
 for(const xml of ['<Error><Code>secret-user-value</Code></Error>','<Error><Code>AccessDenied</Code><Code>RequestExpired</Code></Error>','<Code>AccessDenied</Code>','<Error><Code>AccessDenied</Code>','<Error><Code>AccessDenied</Code>'+ 'x'.repeat(9000)+'</Error>']){
  const f=errorResponse(xml);
  await assert.rejects(load(async()=>f.response).putDroneStorageBytes('https://storage/secret',new Uint8Array([1]),'video/mp4'),e=>{assert.equal(e.storageCode,'UNKNOWN');assert.equal(e.response.status,403);return true;});
  assert.ok(f.counts().reads<=2);assert.equal(f.counts().cancelled,1);
 }
});
test('Operator diagnostic read failure preserves original storage HTTP status',async()=>{
 const response={ok:false,status:403,body:{getReader:()=>({read:async()=>{throw Error('secret body failure');},cancel:async()=>{},releaseLock:()=>{}})}};
 await assert.rejects(load(async()=>response).putDroneStorageBytes('https://storage/secret',new Uint8Array([1]),'video/mp4'),e=>e.response.status===403&&e.storageCode==='UNKNOWN');
});

test('Survey storage transport exposes only safe retry metadata and omits API credentials', async () => {
  const h = require('./helpers/roadfe-screen.cjs').harness({ modules: { 'expo/fetch': { async fetch(_url, init) {
    assert.equal(init.credentials, 'omit');
    assert.deepEqual(init.headers, { 'Content-Type': 'video/mp4' });
    return new Response('payload is private', { status: 429, headers: { 'Retry-After': '2' } });
  } } } });
  const { putDroneStorageBytes, parseDroneRetryAfterMs } = h.load('src/api/droneStorageTransfer.ts');
  const date = new Date(Date.now() + 5000).toUTCString();
  assert.ok(parseDroneRetryAfterMs(date) > 0);
  assert.equal(parseDroneRetryAfterMs('-5'), undefined);
  await assert.rejects(putDroneStorageBytes('https://storage.invalid/1', Uint8Array.of(3), 'video/mp4'), error => {
    assert.equal(error.response.status, 429);
    assert.equal(error.retryAfterMs, 2000);
    assert.equal(error.storageCode, 'UNKNOWN');
    assert.ok(!JSON.stringify(error).includes('payload is private'));
    return true;
  });
});
