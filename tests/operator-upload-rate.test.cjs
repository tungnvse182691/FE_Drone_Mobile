const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/drone/uploadRate.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:mod,exports:mod.exports});
const {uploadRateSample,uploadBytesPerSecond}=mod.exports;

test('Upload average excludes resumed bytes and measures only newly acknowledged parts',()=>{
 const baseline=uploadRateSample(null,4*1024**2,10*1024**2,1000);
 assert.equal(uploadBytesPerSecond(baseline,2000),null);
 const next=uploadRateSample(baseline,6*1024**2,10*1024**2,3000);
 assert.equal(uploadBytesPerSecond(next,3000),1024**2);
 assert.equal(uploadBytesPerSecond(next,5000),512*1024,'average falls while waiting, rather than freezing at an old rate');
 assert.equal(uploadBytesPerSecond(uploadRateSample(null,6*1024**2,10*1024**2,7000),8000),null,'a new attempt starts a new baseline');
});
test('Upload rate rejects invalid, regressing and stale progress without NaN or infinity',()=>{
 const baseline=uploadRateSample(null,20,100,1000);
 for(const [sent,total,now] of [[19,100,2000],[30,99,2000],[101,100,2000],[NaN,100,2000],[30,100,900]])assert.equal(uploadRateSample(baseline,sent,total,now),baseline);
 for(const now of [1000,999,NaN,Infinity])assert.equal(uploadBytesPerSecond(baseline,now),null);
 assert.equal(uploadRateSample(null,0,0,1000),null);
 assert.equal(uploadBytesPerSecond(null,1000),null);
});

const {screen}=require('./helpers/roadfe-screen.cjs');
const component='src/components/drone/UploadTransferRate.tsx';
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
test('Upload rate shows measured average, waits for fresh bytes, and releases its timer on unmount',async()=>{
 const originalSet=global.setInterval,originalClear=global.clearInterval;
 let tick,cleared=0;
 global.setInterval=fn=>{tick=fn;return 77;};global.clearInterval=id=>{assert.equal(id,77);cleared++;};
 let now=1000;
 const props={sample:uploadRateSample(null,4*1024**2,10*1024**2,now)};
 const s=screen(component,{exportName:'UploadTransferRate',props,modules:{'./uploadRate':{...mod.exports,uploadRateNow:()=>now}}});
 try{
  s.render();await s.flush();assert.match(text(s),/Đang đo tốc độ/);assert.equal(typeof tick,'function');
  now=3000;props.sample=uploadRateSample(props.sample,6*1024**2,10*1024**2,now);tick();s.render();await s.flush();
  assert.match(text(s),/Tốc độ tải TB · 1,00 MiB\/s/);assert.doesNotMatch(text(s),/ETA|còn lại/);
  now=5000;tick();await s.flush();assert.match(text(s),/512,0 KiB\/s/);
 }finally{s.unmount();global.setInterval=originalSet;global.clearInterval=originalClear;}
 assert.equal(cleared,1);
});
