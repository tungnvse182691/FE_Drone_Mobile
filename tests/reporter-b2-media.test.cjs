const test=require('node:test'),assert=require('node:assert/strict');
const {mediaRuntime,jpeg,png}=require('./helpers/reporter-media.cjs');
const asset={uri:'file://cache/source.jpg',fileName:'source.jpg',mediaType:'image/jpeg',capturedAt:'2026-10-31T00:00:00.000Z'};
test('B2 admission preserves verified bytes in private final file before returning metadata',async()=>{
 const r=mediaRuntime();r.files.set(asset.uri,jpeg);const p=await r.load().preserveReporterPhoto(asset,()=>true);
 assert.match(p.uri,/^file:\/\/private\/documents\/reporter-photos-v1\/[a-f0-9-]+\.jpg$/);
 assert.deepEqual(r.files.get(p.uri),jpeg);assert.equal(p.capturedAt,asset.capturedAt);assert.equal(p.sizeBytes,jpeg.length);
 assert.equal(p.checksumSha256,require('node:crypto').createHash('sha256').update(jpeg).digest('hex'));
 assert.ok(r.files.has(asset.uri));assert.equal(p.storagePolicy,'REPORTER_PRIVATE_PLAINTEXT_V1');assert.equal(p.vault,undefined);
 assert.deepEqual(r.events,['read','hash','directory','write','move','read','hash']);
});
for(const [name,bytes,meta,code] of [
 ['PNG',png,{fileName:'x.png',mediaType:'image/png'},null],
 ['HEIC',jpeg,{fileName:'x.heic',mediaType:'image/heic'},'photo_type_invalid'],
 ['WebP',Uint8Array.from([82,73,70,70]),{fileName:'x.webp',mediaType:'image/webp'},'photo_type_invalid'],
 ['empty',new Uint8Array(),{},'photo_size_invalid'],
 ['false MIME',jpeg,{mediaType:'image/png'},'photo_type_invalid'],
 ['false extension',jpeg,{fileName:'x.png'},'photo_type_invalid'],
 ['invalid magic',Uint8Array.from([1,2,3]),{},'photo_type_invalid'],
]) test('B2 admission '+name,async()=>{
 const r=mediaRuntime();r.files.set(asset.uri,bytes);const promise=r.load().preserveReporterPhoto({...asset,...meta},()=>true);
 if(code){await assert.rejects(promise,e=>e.code===code);assert.ok(!r.events.includes('write'));}else assert.equal((await promise).mediaType,'image/png');
});
test('B2 size precheck rejects oversized file without allocating bytes',async()=>{
 const r=mediaRuntime({size:20*1024*1024+1});r.files.set(asset.uri,jpeg);
 await assert.rejects(r.load().preserveReporterPhoto(asset,()=>true),e=>e.code==='photo_size_invalid');assert.deepEqual(r.events,[]);
});
for(const fail of ['read','directory','write','move']) test('B2 '+fail+' failure never admits partial file and retains source',async()=>{
 const r=mediaRuntime({fail});r.files.set(asset.uri,jpeg);
 await assert.rejects(r.load().preserveReporterPhoto(asset,()=>true),e=>e.code===('photo_'+(fail==='directory'?'write':fail)+'_failed'));
 assert.ok(r.files.has(asset.uri));assert.ok(![...r.files.keys()].some(k=>k.includes('reporter-photos-v1')&&!k.endsWith('.partial')));
});
for(const [name,corrupt] of [
 ['truncated', input=>input.slice(0,-1)],
 ['same-size substituted', input=>Uint8Array.from(input,(byte,index)=>index===3?byte+1:byte)],
]) test(`B2 rejects ${name} copy and keeps only the source`,async()=>{
 const r=mediaRuntime({corrupt});r.files.set(asset.uri,jpeg);
 await assert.rejects(r.load().preserveReporterPhoto(asset,()=>true),e=>e.code==='photo_copy_mismatch');
 assert.deepEqual([...r.files.entries()],[[asset.uri,jpeg]]);
});
for(const step of ['read','hash']) test('B2 late '+step+' after scope invalidation cannot return owned media',async()=>{
 let current=true;const r=mediaRuntime({[step]:async()=>{current=false;}});r.files.set(asset.uri,jpeg);
 await assert.rejects(r.load().preserveReporterPhoto(asset,()=>current),e=>e.code==='photo_context_changed');assert.ok(!r.events.includes('write'));
});

test('takeover duplicate bytes are rejected before private copy or vault allocation',async()=>{
 const r=mediaRuntime();r.files.set(asset.uri,jpeg);const m=r.load(),first=await m.preserveReporterPhoto(asset,()=>true);
 const before=[...r.files.keys()],writes=r.events.filter(e=>['directory','write','move'].includes(e)).length;
 const alias={...asset,uri:'content://provider/another.jpg'};r.files.set(alias.uri,jpeg);
 await assert.rejects(m.preserveReporterPhoto(alias,()=>true,[first.checksumSha256]),e=>e.code==='photo_already_selected');
 assert.deepEqual([...r.files.keys()], [...before,alias.uri]);
 assert.equal(r.events.filter(e=>['directory','write','move'].includes(e)).length,writes);
 assert.deepEqual(r.files.get(first.uri),jpeg);assert.deepEqual(r.files.get(asset.uri),jpeg);
});
