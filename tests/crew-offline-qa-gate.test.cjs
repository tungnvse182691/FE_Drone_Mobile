const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
function load(native){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('modules/roadguard-offline-crypto/index.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m,exports:m.exports,URL,require:()=>({requireOptionalNativeModule:()=>native})});return m.exports;}
const qa={qaSoftwareEnabled:true,installationId:async()=> 'device',qaCapability:async()=> 'capability',qaCreateKeys:async()=> 'keys',qaPublicKeys:async()=> 'public',qaSignManifest:async()=> 'signature',verifyManifest:async()=>true};
test('QA signer is limited to native debuggable emulator proof and sandbox API transport',async()=>{const m=load(qa);assert.equal(m.NATIVE_ACCEPTANCE_VERIFIED,false);const provider=m.offlineQaNativeFor('http://127.0.0.1:18181/api/v1');assert.ok(provider);assert.equal(await provider.signManifest('binding','manifest'),'signature');for(const url of ['https://production.example/api/v1','http://127.0.0.1:80/api/v1','http://127.0.0.1:18181/other','http://user@127.0.0.1:18181/api/v1','http://127.0.0.1:18181/api/v1?x=1'])assert.equal(m.offlineQaNativeFor(url),null);});
test('release and Expo Go cannot select QA provider even on local API',()=>{for(const native of [null,{...qa,qaSoftwareEnabled:false},{}])assert.equal(load(native).offlineQaNativeFor('http://127.0.0.1:18181/api/v1'),null);});
test('a client without the native bridge cannot use offline signing or agreement',()=>{
  const {offlineNative,unavailableCapability,NATIVE_ACCEPTANCE_VERIFIED}=load(null);
  assert.equal(offlineNative,null);
  assert.equal(unavailableCapability.available,false);
  assert.equal(unavailableCapability.signingUsable,false);
  assert.equal(unavailableCapability.agreementUsable,false);
  assert.equal(unavailableCapability.reason,'BLOCKED_NATIVE_MODULE_UNAVAILABLE');
  assert.equal(NATIVE_ACCEPTANCE_VERIFIED,false);
});
