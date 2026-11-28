const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),cp=require('node:child_process'),crypto=require('node:crypto');
function load(file){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,Uint8Array,Date,require});return m.exports;}
const p=load('src/api/crewOfflineProtocol.ts'),c=load('src/api/crewOfflineCrypto.ts');
const sha=async s=>crypto.createHash('sha256').update(s).digest('hex'),digest=async b=>new Uint8Array(crypto.createHash('sha256').update(b).digest());
const guid=()=>crypto.randomUUID(),projectId=guid(),batchId=guid(),registrationId=guid();
const dll='.cache/c10-dotnet/bin/net9.0/Reference.dll';
function oracle(request){const r=cp.spawnSync('dotnet',[dll],{input:JSON.stringify(request).replace(/\{"decimal":"(-?[0-9.]+)"\}/g,'$1')+'\n',encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout.trim());}
function operation(kind='FIELD_ACCEPT') {const o={schemaVersion:1,originId:guid(),kind,originalActorId:guid(),sourceDeviceId:guid(),snapshotId:guid(),taskId:guid(),assignmentId:guid(),taskVersion:'AAAAAAAAB9E=',corePayloadHash:'0'.repeat(64),dependencies:[],claimedFinishedAt:null,fieldStart:null,fieldSubmission:null,repair:null,fieldAction:null};o.effectId=o.originId;o.fieldAction={reason:'Accept',assignedToUserId:null,handover:null};return o;}
function reference(o){return oracle({mode:'vector',projectId,batchId,registrationId,operation:o});}
// Build the committed source-derived oracle, without changing Backend or downloading packages.
test('C10A .NET reference executable builds from committed source extracts',()=>{const r=cp.spawnSync('dotnet',['build','tests/c10-reference/Reference.csproj','--nologo'],{encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);});
test('admission evidence size preserves legacy bytes and matches the official nullable long DTO',async()=>{
 for(const kind of ['FIELD_SUBMISSION','REPAIR_ASSESSMENT']) {
  const o=operation(kind);o.fieldAction=null;
  const input={originId:o.originId,deviceId:o.sourceDeviceId,evidence:[{captureOriginId:guid(),fileId:null,purpose:'BEFORE',checksumSha256:'a'.repeat(64),mediaType:'image/jpeg',capturedAt:null,attemptChecklist:null}]};
  if(kind==='FIELD_SUBMISSION'){input.startOriginId=guid();input.captureType='BEFORE';o.fieldSubmission=input;}
  else {input.fieldFirstStartId=guid();o.repair={resourceId:guid(),action:'assessment',assessment:input};}
  const core=()=>kind==='FIELD_SUBMISSION'?p.fieldCoreHash(o,sha):p.repairCoreHash(o,sha);
  o.corePayloadHash=await core();const legacy=p.serializeOfflineOperation(o),legacyHash=o.corePayloadHash;
  for(const size of [null,undefined,1,4294967296,Number.MAX_SAFE_INTEGER]) {
   input.evidence[0].sizeBytes=size;o.corePayloadHash=await core();const r=reference(o);assert.ok(!r.error,r.error);
   assert.equal(p.serializeOfflineOperation(o),r.operation);await p.describeOfflineOperation(o,sha);
   if(size==null){assert.equal(o.corePayloadHash,legacyHash);assert.equal(p.serializeOfflineOperation(o),legacy);}
   else {const wire=JSON.parse(r.operation);assert.equal((wire.fieldSubmission??wire.repair.assessment).evidence[0].sizeBytes,size);assert.notEqual(o.corePayloadHash,legacyHash);}
  }
  for(const size of [NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1]){input.evidence[0].sizeBytes=size;await assert.rejects(core());}
 }
});
for(const reason of ['plain','Hoàng Hải / 😀','quote " slash \\ <>&\' + `','\b\t\n\f\r\u0000\u007f\u2028'])test('C10A .NET FIELD_ACCEPT byte/hash/claim/attached parity '+JSON.stringify(reason),async()=>{
 const o=operation();o.fieldAction.reason=reason;const r=reference(o);assert.ok(!r.error,r.error);o.corePayloadHash=await p.fieldCoreHash(o,sha);
 assert.equal(p.serializeOfflineOperation(o),r.operation);const d=await p.describeOfflineOperation(o,sha);assert.equal(JSON.stringify(d),JSON.stringify(r.descriptor));
 const manifest=p.canonicalOfflineManifest(projectId,batchId,registrationId,[d]);assert.equal(manifest,r.manifest);
 assert.equal(Buffer.from(await c.directSyncDigest(Buffer.from(manifest),digest)).toString('hex'),r.digest);
 assert.equal(await p.canonicalOfflineAttached(batchId,registrationId,[o],r.signature,sha),r.attached);
 // .NET SignHash/P1363 -> Node verify(data SHA256), with domain separation.
 const data=Buffer.concat([Buffer.from('roadguard.h5.direct-sync.v1\0'),Buffer.from(manifest)]);
 const key=crypto.createPublicKey({key:Buffer.from(r.publicKey,'base64'),format:'der',type:'spki'});
 assert.equal(crypto.verify('sha256',data,{key,dsaEncoding:'ieee-p1363'},Buffer.from(r.signature,'base64')),true);
 assert.equal(crypto.verify('sha256',Buffer.concat([data,Buffer.from('x')]),{key,dsaEncoding:'ieee-p1363'},Buffer.from(r.signature,'base64')),false);
 const wrong=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});assert.equal(crypto.verify('sha256',data,{key:wrong.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(r.signature,'base64')),false);
 const signature=crypto.sign('sha256',data,{key:wrong.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64');
 const publicKey=wrong.publicKey.export({format:'der',type:'spki'}).toString('base64');
 assert.equal(oracle({mode:'verify',claim:Buffer.from(manifest).toString('base64'),signature,publicKey}).valid,true);
 assert.equal(oracle({mode:'verify',claim:Buffer.from(manifest+'x').toString('base64'),signature,publicKey}).valid,false);
});
test('C10A .NET FIELD and REPAIR match signed bytes for per-capture GPS', async () => {
  for (const kind of ['FIELD_SUBMISSION', 'REPAIR_ASSESSMENT']) {
    const op = operation(kind);
    op.fieldAction = null;
    const photo = {
      fileId: null, purpose: 'BEFORE', checksumSha256: 'a'.repeat(64),
      mediaType: 'image/jpeg', sizeBytes: 1,
    };
    const input = {
      originId: op.originId,
      deviceId: op.sourceDeviceId,
      evidence: [
        { ...photo, captureOriginId: guid(), coordinates: { longitude: 0, latitude: 0, accuracyMeters: 0, source: 'CAPTURE', acquiredAt: '2026-11-28T01:02:03.120Z' } },
        { ...photo, captureOriginId: guid(), coordinates: { longitude: -1e-7, latitude: Number.MIN_VALUE, accuracyMeters: 1e17, source: 'EXIF' } },
        { ...photo, captureOriginId: guid() },
      ],
    };
    if (kind === 'FIELD_SUBMISSION') {
      op.fieldSubmission = { ...input, startOriginId: guid(), captureType: 'MEASUREMENT' };
      op.corePayloadHash = await p.fieldCoreHash(op, sha);
    } else {
      op.repair = { resourceId: guid(), action: 'assessment', assessment: { ...input, fieldFirstStartId: guid() } };
      op.corePayloadHash = await p.repairCoreHash(op, sha);
    }
    const r = reference(op);
    assert.ok(!r.error, r.error);
    assert.equal(p.serializeOfflineOperation(op), r.operation);
    const descriptor = await p.describeOfflineOperation(op, sha);
    assert.equal(JSON.stringify(descriptor), JSON.stringify(r.descriptor));
    const manifest = p.canonicalOfflineManifest(projectId, batchId, registrationId, [descriptor]);
    assert.equal(manifest, r.manifest);
    assert.equal(Buffer.from(await c.directSyncDigest(Buffer.from(manifest), digest)).toString('hex'), r.digest);
    assert.equal(await p.canonicalOfflineAttached(batchId, registrationId, [op], r.signature, sha), r.attached);
  }
});
for(const date of ['2026-10-28T01:02:03Z','2026-10-28T01:02:03.1200000+07:00','2026-10-28T01:02:03.1234567-04:30'])test('C10A .NET timestamp and Guid normalization '+date,async()=>{const o=operation('FIELD_START');o.originId=o.originId.toUpperCase();o.effectId=o.originId;o.fieldAction=null;o.claimedFinishedAt=date;o.fieldStart={originId:o.originId,claimedAt:date,deviceId:o.sourceDeviceId};const r=reference(o);assert.ok(!r.error,r.error);o.corePayloadHash=await p.fieldCoreHash(o,sha);assert.equal(p.serializeOfflineOperation(o),r.operation);assert.equal((await p.describeOfflineOperation(o,sha)).envelopeHash,r.descriptor.envelopeHash);});
test('C10A .NET repair null/default and assessment optional property parity',async()=>{for(const kind of ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH']){const o=operation(kind);o.fieldAction=null;const body={originId:o.originId,deviceId:o.sourceDeviceId};const action=kind==='REPAIR_ASSESSMENT'?'assessment':kind==='REPAIR_EXECUTION_START'?'execution-start':'execution-finish';if(action==='assessment'){body.fieldFirstStartId=guid();body.stopConditions={'a&b':null,ok:true};}else{body.claimedAt='2026-10-28T01:02:03Z';body[action==='execution-start'?'fieldFirstStartId':'executionStartId']=guid();if(action==='execution-start')body.assessmentId=guid();}o.repair={resourceId:guid(),action,[action==='assessment'?'assessment':action==='execution-start'?'start':'finish']:body};const r=reference(o);assert.ok(!r.error,r.error);assert.equal(typeof p.repairCoreHash,'function');o.corePayloadHash=await p.repairCoreHash(o,sha);assert.equal(o.corePayloadHash,JSON.parse(r.operation).corePayloadHash);assert.equal(p.serializeOfflineOperation(o),r.operation);assert.equal((await p.describeOfflineOperation(o,sha)).envelopeHash,r.descriptor.envelopeHash);await assert.rejects(p.describeOfflineOperation({...o,corePayloadHash:'0'.repeat(64)},sha));}});
test('C10A manifest canonical sort normalizes case, rejects duplicates and invalid hash',async()=>{const o=operation();o.corePayloadHash=await p.fieldCoreHash(o,sha);const a=await p.describeOfflineOperation(o,sha),b={...a,originId:guid(),effectId:null};b.effectId=b.originId;const m=p.canonicalOfflineManifest(projectId,batchId,registrationId,[a,b]);assert.equal(m,p.canonicalOfflineManifest(projectId,batchId,registrationId,[b,a]));assert.throws(()=>p.canonicalOfflineManifest(projectId,batchId,registrationId,[a,a]));assert.throws(()=>p.canonicalOfflineManifest(projectId,batchId,registrationId,[{...a,envelopeHash:'not-a-hash'}]));});

test('REPAIR assessment hash retains decimal scale, optional stop conditions and source identity',async()=>{
 for(const stopConditions of [undefined,null,{'Dừng khi ngập':true,unknown:null}]){
  const o=operation('REPAIR_ASSESSMENT');o.fieldAction=null;
  o.repair={resourceId:guid(),action:'assessment',assessment:{originId:o.originId,fieldFirstStartId:guid(),deviceId:o.sourceDeviceId,
   measurements:[{sampleId:'depth',type:'DepressionDepth',value:{decimal:'2.50'},state:'KNOWN',dimension:'LENGTH',unit:'cm',instrument:'Thước',method:'Đo trực tiếp'}],
   evidence:[],locationProof:{kind:'GPS',longitude:106.5,latitude:10.5},stopConditions}};
  const r=reference(o);assert.ok(!r.error,r.error);o.corePayloadHash=await p.repairCoreHash(o,sha);
  assert.equal(o.corePayloadHash,JSON.parse(r.operation).corePayloadHash);await p.describeOfflineOperation(o,sha);
  for(const field of ['taskId','originalActorId'])await assert.rejects(p.describeOfflineOperation({...o,[field]:guid()},sha));
  await assert.rejects(p.describeOfflineOperation({...o,repair:{...o.repair,resourceId:guid()}},sha));
 }
});
test('C10A fail closed invalid bodies, dependencies, dates and unsafe numeric domain',async()=>{const o=operation();o.corePayloadHash=await p.fieldCoreHash(o,sha);for(const change of [{effectId:guid()},{corePayloadHash:'A'.repeat(64)},{dependencies:[o.originId]},{dependencies:[projectId,projectId]},{taskVersion:'0'},{fieldAction:{reason:'',assignedToUserId:null}},{claimedFinishedAt:'2026-02-30T00:00:00Z'},{unknown:'x'}])await assert.rejects(p.describeOfflineOperation({...o,...change},sha));assert.throws(()=>p.serializeOfflineOperation({...o,fieldStart:{originId:guid(),claimedAt:'2026-10-28T01:02:03Z',monotonicMilliseconds:2**54}}));});
test('C10A P1363/SPKI bounds reject DER, wrong curve, trailing bytes and noncanonical base64',()=>{const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),key=publicKey.export({format:'der',type:'spki'});assert.equal(c.offlineSigningPublicKey(key.toString('base64')).length,91);assert.throws(()=>c.offlineSigningPublicKey(Buffer.concat([key,Buffer.from('x')]).toString('base64')));assert.throws(()=>c.offlineSigningPublicKey(crypto.generateKeyPairSync('ec',{namedCurve:'secp384r1'}).publicKey.export({format:'der',type:'spki'}).toString('base64')));assert.throws(()=>c.offlineP1363(crypto.sign('sha256',Buffer.from('test'),privateKey).toString('base64')));for(const s of ['AA=','AB==',' AA==',''])assert.throws(()=>c.offlineBase64(s));});
for(const decimal of ['1.20','-0.00','0.000000000000000000000001','12345678901234567890.1234'])test('C10A .NET FIELD submission decimal scale '+decimal,async()=>{
 const o=operation('FIELD_SUBMISSION');o.fieldAction=null;o.fieldSubmission={originId:o.originId,startOriginId:guid(),deviceId:o.sourceDeviceId,captureType:'BEFORE',measurements:[{sampleId:'sample',type:'AREA',value:{decimal},state:'KNOWN',dimension:'AREA',unit:'m2',longitude:106.1234,latitude:10.5,instrument:'ruler',method:'manual'}],evidence:[{captureOriginId:guid(),fileId:guid(),purpose:'BEFORE',checksumSha256:'a'.repeat(64),mediaType:'image/jpeg',capturedAt:'2026-10-28T03:04:05.1000000-00:00'}],locationProof:{kind:'GPS',longitude:106.1234,latitude:10.5}};
 const r=reference(o);assert.ok(!r.error,r.error);o.corePayloadHash=await p.fieldCoreHash(o,sha);assert.equal(p.serializeOfflineOperation(o),r.operation);assert.equal((await p.describeOfflineOperation(o,sha)).envelopeHash,r.descriptor.envelopeHash);
});
test('C10A .NET DateTimeOffset UTC bounds and malformed surrogate fail closed',()=>{for(const date of ['0001-01-01T00:00:00+14:00','9999-12-31T23:59:59-14:00']){const o={...operation(),claimedFinishedAt:date};assert.ok(reference(o).error);assert.throws(()=>p.serializeOfflineOperation(o));}assert.throws(()=>p.offlineWebString('\ud800'));assert.throws(()=>p.offlineGuid('{'+guid()));});
test('C10A async hashing cannot change signed source bytes',async()=>{const o=operation();o.corePayloadHash=await p.fieldCoreHash(o,sha);const expected=await p.describeOfflineOperation(o,sha);const d=await p.describeOfflineOperation(o,async bytes=>{o.fieldAction.reason='changed';return sha(bytes);});assert.equal(d.envelopeHash,expected.envelopeHash);o.fieldAction.reason='Accept';const expectedAttached=await p.canonicalOfflineAttached(batchId,registrationId,[o],'signature',sha);const attached=await p.canonicalOfflineAttached(batchId,registrationId,[o],'signature',async bytes=>{o.fieldAction.reason='changed';return sha(bytes);});assert.equal(attached,expectedAttached);});
test('C10A .NET validates Node negative signatures, DER and wrong public keys',()=>{const r=reference(operation()),key=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),data=Buffer.concat([Buffer.from('roadguard.h5.direct-sync.v1\0'),Buffer.from(r.manifest)]);const publicKey=key.publicKey.export({format:'der',type:'spki'}).toString('base64');const der=crypto.sign('sha256',data,key.privateKey).toString('base64');assert.ok(oracle({mode:'verify',claim:Buffer.from(r.manifest).toString('base64'),signature:der,publicKey}).error);assert.equal(oracle({mode:'verify',claim:Buffer.from(r.manifest).toString('base64'),signature:r.signature,publicKey}).valid,false);assert.ok(oracle({mode:'verify',claim:Buffer.from(r.manifest).toString('base64'),signature:r.signature,publicKey:'AA=='}).error);});
test('C10A snapshot retains IEEE negative zero and rejects nonfinite numbers before hashing',async()=>{const o=operation('FIELD_SUBMISSION');o.fieldAction=null;o.fieldSubmission={originId:o.originId,startOriginId:guid(),deviceId:o.sourceDeviceId,captureType:'BEFORE',locationProof:{kind:'GPS',longitude:-0,latitude:10}};o.corePayloadHash=await p.fieldCoreHash(o,sha);const d=await p.describeOfflineOperation(o,sha);assert.equal(d.envelopeHash,await sha(p.serializeOfflineOperation(o)));for(const n of [NaN,Infinity,-Infinity]){o.fieldSubmission.locationProof.longitude=n;await assert.rejects(p.describeOfflineOperation(o,sha));await assert.rejects(p.canonicalOfflineAttached(batchId,registrationId,[o],'signature',sha));}});
test('C10A committed .NET vector verifies and is byte-identical on regeneration',async()=>{const v=JSON.parse(fs.readFileSync('tests/c10-reference/vector.json','utf8')),r=oracle(v.request),o=v.request.operation;o.corePayloadHash=await p.fieldCoreHash(o,sha);assert.equal(p.serializeOfflineOperation(o),v.expected.operation);assert.equal(r.manifest,v.expected.manifest);assert.equal(r.digest,v.expected.digest);const data=Buffer.concat([Buffer.from('roadguard.h5.direct-sync.v1\0'),Buffer.from(v.expected.manifest)]);assert.equal(await c.verifyDirectSyncClaim(Buffer.from(v.expected.manifest),v.expected.signature,v.expected.publicKey,digest,async(key,d,sig)=>{assert.equal(Buffer.from(d).toString('hex'),v.expected.digest);return crypto.verify('sha256',data,{key:crypto.createPublicKey({key:Buffer.from(key),format:'der',type:'spki'}),dsaEncoding:'ieee-p1363'},Buffer.from(sig));}),true);});
test('C10A signature rejects reordered descriptor bytes, not canonical input order',async()=>{const o=operation();o.corePayloadHash=await p.fieldCoreHash(o,sha);const a=await p.describeOfflineOperation(o,sha),b={...a,originId:guid(),effectId:null};b.effectId=b.originId;const manifest=p.canonicalOfflineManifest(projectId,batchId,registrationId,[a,b]),wrong=JSON.parse(manifest);wrong.items.reverse();const bytes=s=>Buffer.concat([Buffer.from('roadguard.h5.direct-sync.v1\0'),Buffer.from(s)]),key=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),signature=crypto.sign('sha256',bytes(manifest),{key:key.privateKey,dsaEncoding:'ieee-p1363'});assert.equal(crypto.verify('sha256',bytes(JSON.stringify(wrong)),{key:key.publicKey,dsaEncoding:'ieee-p1363'},signature),false);assert.throws(()=>c.offlineBase64('A'.repeat(176)));});
