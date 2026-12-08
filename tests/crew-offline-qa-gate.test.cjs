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
test('Ubuntu QA wrapped-software compatibility gate requires debug emulator + exact Ubuntu QA API + allowlisted QA Crew account',()=>{
  const m=load(qa);
  const valid={actor:'11111111-1111-4111-8111-111111111111',role:'REPAIR_CREW',environment:'https://roadguardsystem.tail79aea8.ts.net/api/v1',accountEmail:'crew-kenh-dong-1@roadguard.example.test'};
  assert.equal(m.offlineQaWrappedSoftwareAllowed(valid),true);
  // offlineQaNativeFor stays strictly Docker loopback only (never Ubuntu QA)
  assert.equal(m.offlineQaNativeFor(valid.environment),null);
  // Reject non-allowlisted account (e.g. crew-kenh-dong-2), wrong role, wrong env/protocol/query/port, missing email
  for(const bad of [
    {...valid,accountEmail:'crew-kenh-dong-2@roadguard.example.test'},
    {...valid,accountEmail:''},
    {...valid,role:'DRONE_OPERATOR'},
    {...valid,actor:''},
    {...valid,environment:'http://roadguardsystem.tail79aea8.ts.net/api/v1'},
    {...valid,environment:'https://roadguardsystem.tail79aea8.ts.net:8443/api/v1'},
    {...valid,environment:'https://roadguardsystem.tail79aea8.ts.net/api/v1?x=1'},
    {...valid,environment:'https://production.example.com/api/v1'},
    {...valid,environment:'http://127.0.0.1:18181/api/v1'},
  ]) assert.equal(m.offlineQaWrappedSoftwareAllowed(bad),false);
  // Release / Expo Go (qaSoftwareEnabled false or null native) always denied
  for(const native of [null,{...qa,qaSoftwareEnabled:false},{}]) {
    assert.equal(load(native).offlineQaWrappedSoftwareAllowed(valid),false);
  }
});
