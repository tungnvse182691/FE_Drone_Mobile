const { withTestFixture } = require('./helpers/test-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
const {pathToFileURL,fileURLToPath}=require('node:url');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function fixture(temp, options={}){
 const root=temp.directory(),dbPath=path.join(root,'draft.db');let disk,sourceSize,offline=false;
 const reopen=()=>{disk?.close();disk=temp.openDatabase(dbPath);disk.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT); CREATE TABLE IF NOT EXISTS task_cache(id TEXT PRIMARY KEY,kind TEXT,data TEXT,cached_at TEXT)');};reopen();
 const db={getFirstAsync:async(sql,...args)=>disk.prepare(sql).get(...args),runAsync:async(sql,...args)=>disk.prepare(sql).run(...args),getAllAsync:async(sql,...args)=>disk.prepare(sql).all(...args)};
 const listeners=new Set();let actor=id(1),sid='A',env='https://fixture.test',copy=async(from,to)=>fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);
 const docs=pathToFileURL(root+path.sep).href;
 class File {constructor(...parts){this.uri=parts.map(p=>p.uri??p).join('/').replace(/([^:])\/{2,}/g,'$1/');this.uri=new URL(this.uri).href;}get exists(){return fs.existsSync(fileURLToPath(this.uri));}get size(){return this.uri.endsWith('/source.mp4')&&sourceSize!==undefined?sourceSize:this.exists?fs.statSync(fileURLToPath(this.uri)).size:0;}async copy(to){await copy(fileURLToPath(this.uri),fileURLToPath(to.uri));}async move(to){fs.renameSync(fileURLToPath(this.uri),fileURLToPath(to.uri));this.uri=to.uri;}open(){const bytes=fs.readFileSync(fileURLToPath(this.uri));let offset=0;return {get offset(){return offset;},set offset(v){offset=v;},readBytes:async length=>{const chunk=Uint8Array.from(bytes.subarray(offset,offset+Math.min(length,2)));offset+=chunk.length;return chunk;},close(){}};}readableStream(){const bytes=fs.readFileSync(fileURLToPath(this.uri));let offset=0;return new ReadableStream({pull(controller){if(offset>=bytes.length){controller.close();return;}const end=Math.min(offset+2,bytes.length);controller.enqueue(Uint8Array.from(bytes.subarray(offset,end)));offset=end;}});}}
 class Directory extends File {create(){fs.mkdirSync(fileURLToPath(this.uri),{recursive:true});}}
 const watchers=new Map(),appListeners=new Set();
 let appState='active';
 if(options.watch!==false)File.prototype.watch=function(callback){
  const uri=this.uri;watchers.set(uri,callback);
  return {remove:()=>{if(watchers.get(uri)===callback)watchers.delete(uri);}};
 };
 Object.defineProperties(File.prototype,{
  modificationTime:{configurable:true,get(){return this.exists?fs.statSync(fileURLToPath(this.uri)).mtimeMs:null;}},
  creationTime:{configurable:true,get(){return this.exists?fs.statSync(fileURLToPath(this.uri)).birthtimeMs:null;}},
 });
 const task={id:id(2),projectId:id(3),operatorId:actor,version:'AAAAAAAAAAE='};
 if(options.configureFile)options.configureFile(File);
 const deps={'expo-file-system':{File,Directory,Paths:{document:{uri:docs},get availableDiskSpace(){return typeof options.diskSpace==='function'?options.diskSpace():options.diskSpace??4*1024**3;}}},'expo-crypto':{randomUUID},'../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},'../store/auth':{useAuthStore:{getState:()=>({token:sid,status:'AUTHENTICATED',user:{id:actor,role_code:'DRONE_OPERATOR'}}),subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}}},'./authApi':{passwordSessionIdentity:()=>JSON.stringify([actor,sid])},'./client':{apiClient:{defaults:{get baseURL(){return env;}}}},'./droneApi':{getOperatorSurveyTaskDetailReal:async()=>{if(offline)throw {request:{}};return {data:task,etag:`"${task.version}"`};}}};
 deps['react-native']={Platform:{OS:'android',Version:options.androidApi??33},
  AppState:{get currentState(){return appState;},addEventListener:(_,fn)=>{appListeners.add(fn);return {remove:()=>appListeners.delete(fn)};}}};
 const cached={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/operatorOfflineCache.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:cached,exports:cached.exports,require:n=>n==='../hooks/useOperatorReadScope'?{operatorReadScope:()=>JSON.stringify([env,actor,sid])}:deps[n],Date});
 deps['./operatorOfflineCache']=cached.exports;
 const vaults=new Map(),nativeCalls=[];
 const native=options.native?{
  prepareMediaKey:async()=>({available:true,securityLevel:'SOFTWARE'}),
  sealMedia:async(binding,assetId,uri)=>{nativeCalls.push(['seal',assetId]);const data=fs.readFileSync(fileURLToPath(uri));vaults.set(assetId,data);options.onSeal?.();return {version:1,assetId,sizeBytes:data.length,checksumSha256:require('node:crypto').createHash('sha256').update(data).digest('hex'),...options.sealMetadata};},
  readMediaRange:async(binding,assetId,offset,length)=>{nativeCalls.push(['read',length]);options.onRead?.();if(options.readError)throw Error('key_unavailable');return vaults.get(assetId).subarray(offset,offset+length).toString('base64');}
 }:null;
 deps['../../modules/roadguard-offline-crypto']={offlineNative:native};
 const vaultModule={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/offline/mediaVaultAccess.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:vaultModule,exports:vaultModule.exports,URL,Uint8Array,require:()=>({base64ToBytes:s=>Uint8Array.from(Buffer.from(s,'base64')),bytesToBase64:b=>Buffer.from(b).toString('base64')})});
 deps['../offline/mediaVaultAccess']=vaultModule.exports;
 const shaModule={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneSha256.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:shaModule,exports:shaModule.exports});
 deps['./droneSha256']=shaModule.exports;
 const mod={exports:{}};
 let localUser;
 const localScope=()=>JSON.stringify([env,JSON.stringify([actor,sid]),'']);
 const originalGetState=deps['../store/auth'].useAuthStore.getState;
 deps['../store/auth'].useAuthStore.getState=()=>localUser?{user:localUser,token:null,status:'RESTORING',operatorLocalReadScope:async()=>localScope()}:originalGetState();
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneLocalFiles.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports,require:n=>{if(!deps[n])throw Error(n);return deps[n];},Date,...(options.timers??{setInterval,clearInterval})});
 const source=path.join(root,'source.mp4');fs.writeFileSync(source,Buffer.from([1,2,3,4]));
 const replaceDraft=(record)=>disk.prepare('UPDATE local_draft SET payload = ? WHERE json_extract(payload,\'$.key\') = ?').run(JSON.stringify(record),record.key);
 const seedLegacyVideo=async(saved,withVault=true)=>{
  const {storagePolicy, ...legacy}=saved;
  if(withVault){
   const sealed=await native.sealMedia('',randomUUID(),legacy.uri);
   legacy.vault={...sealed,actor:legacy.actor,environment:legacy.environment,role:'DRONE_OPERATOR'};
  }
  replaceDraft(legacy);
  return legacy;
 };
 const seedLegacyTelemetry=(bytes=Buffer.from('1\n00:00:00,000 --> 00:00:01,000\nGPS\n'))=>{
  const key=randomUUID(),directory=path.join(root,'drone-sources-v1'),file=path.join(directory,key+'.srt');
  fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(file,bytes);
  const record={schema:1,key,actor,environment:env,session:JSON.stringify([actor,sid]),taskId:task.id,projectId:task.projectId,taskVersion:task.version,
   kind:'TELEMETRY',name:'flight.srt',size:bytes.length,uri:pathToFileURL(file).href,partialUri:pathToFileURL(path.join(directory,key+'.partial')).href,checksumSha256:null};
  const rowId='drone-source-v1:'+JSON.stringify([env,actor,task.id])+':'+key;
  const now=new Date().toISOString();
  disk.prepare('INSERT INTO local_draft VALUES (?,?,?,?,?)').run(rowId,'DRONE_LOCAL_SOURCE',JSON.stringify(record),now,now);
  return record;
 };
 return {nativeCalls,vaults,api:mod.exports,reopen,task,source,seedLegacyVideo,seedLegacyTelemetry,replaceDraft,offline:()=>offline=true,asset:{name:'flight.mp4',uri:pathToFileURL(source).href,size:4},rows:()=>disk.prepare('SELECT * FROM local_draft').all(),copy:f=>copy=f,change:(a=actor,s=sid,e=env)=>{actor=a;sid=s;env=e;listeners.forEach(f=>f());},listeners,sourceSize:n=>sourceSize=n,
  watchers,
  appState:state=>{appState=state;appListeners.forEach(fn=>fn(state));},
  cold:()=>{offline=true;localUser={id:actor,role_code:'DRONE_OPERATOR'};},cacheLocal:()=>{const scope=localScope(),resource=`task:${task.id}`;disk.prepare('INSERT OR REPLACE INTO task_cache VALUES (?,?,?,?)').run(JSON.stringify(['operator_read_v1',scope,resource]),'operator_read_v1',JSON.stringify({schema:1,scope,resource,value:{data:task}}),new Date().toISOString());}};
}
async function readRange(fixture,file,offset,length){
 const read=await fixture.api.openDroneFileReader(file);
 return read(offset,length);
}
test('Operator parallel ranges use independent offsets, with legacy vault and Android 9 fallback',withTestFixture('drone-files',async temp=>{
 for(const androidApi of [33,28]){
  const f=fixture(temp,{native:true,androidApi}), local=await f.api.openDroneLocalFiles(id(2));
  const saved=await local.preserve('VIDEO',f.asset);
  const read=await f.api.openDroneFileReader(saved);
  assert.equal(read.supportsParallelReads,androidApi===33);
  if(read.supportsParallelReads){
   const [tail,head]=await Promise.all([read(2,2),read(0,2)]);
   assert.deepEqual(Array.from(tail),[3,4]);
   assert.deepEqual(Array.from(head),[1,2]);
  }else assert.deepEqual(Array.from(await read(0,4)),[1,2,3,4]);
  const legacy=await f.seedLegacyVideo(saved);
  const readLegacy=await f.api.openDroneFileReader(legacy);
  assert.equal(readLegacy.supportsParallelReads,false);
  assert.deepEqual(Array.from(await readLegacy(1,2)),[2,3]);
  local.close();
 }
}));

test('Preparation fails before creating a draft or copying when custody would exhaust device storage',withTestFixture('drone-files', async temp => {
 for(const native of [false,true]){
  const size=837890547,f=fixture(temp,{native,diskSpace:size+64*1024**2-1});
  const r=await f.api.openDroneLocalFiles(id(2));f.sourceSize(size);let copies=0;
  f.copy(()=>{copies++;throw Error('must not start');});
  await assert.rejects(r.preserve('VIDEO',{...f.asset,size}),/drone_file_storage_low/);
  assert.equal(copies,0);assert.equal(f.rows().length,0);assert.equal(f.nativeCalls.length,0);r.close();
 }
}));

test('Low storage is rejected from picker metadata before a cloud provider is opened',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{diskSpace:1,configureFile:File=>{
  Object.defineProperty(File.prototype,'size',{get(){throw Error('provider must not open');}});
 }}),r=await f.api.openDroneLocalFiles(id(2));
 await assert.rejects(r.preserve('VIDEO',f.asset),error=>error.message==='drone_file_storage_low'&&error.availableBytes===1&&error.requiredBytes>f.asset.size);
 assert.equal(f.rows().length,0);r.close();
}));

for(const copiedSize of [4,2,5])test('Cloud metadata avoids reopening the provider; private bytes remain authoritative: '+copiedSize,withTestFixture('drone-files',async temp=>{
 let f,providerProbes=0,copies=0;
 f=fixture(temp,{native:true,configureFile:File=>{
  for(const property of ['size','exists']){
   const original=Object.getOwnPropertyDescriptor(File.prototype,property).get;
   Object.defineProperty(File.prototype,property,{get(){
    if(this.uri.startsWith('content:')){providerProbes++;throw Error('must not reopen a cloud stream');}
    return original.call(this);
   }});
  }
  File.prototype.copy=async function(to){
   assert.ok(this.uri.startsWith('content:'));copies++;
   fs.writeFileSync(fileURLToPath(to.uri),Buffer.alloc(copiedSize,1));
  };
 }});
 const r=await f.api.openDroneLocalFiles(id(2)),events=[];
 const pending=r.preserve('VIDEO',{...f.asset,uri:'content://qa.cloud/video'},event=>events.push(event.stage));
 if(copiedSize===4){
  const saved=await pending;
  assert.equal(saved.size,4);assert.equal(saved.checksumSha256,require('node:crypto').createHash('sha256').update(Buffer.alloc(4,1)).digest('hex'));
  assert.equal(saved.storagePolicy,'PRIVATE_PLAINTEXT_V1');assert.equal(saved.vault,undefined);assert.equal(events.at(-1),'READY');
 }else{
  await assert.rejects(pending,/drone_file_copy_incomplete/);
  assert.equal(f.nativeCalls.length,0);assert.ok(!events.includes('READY'));
  assert.equal(JSON.parse(f.rows()[0].payload).checksumSha256,null);
 }
 assert.equal(providerProbes,0);assert.equal(copies,1);assert.equal(f.rows().length,1);r.close();
}));

test('Only MP4 can be newly preserved and legacy telemetry still checks free space before sealing',withTestFixture('drone-files',async temp=>{
 let free=64*1024**2;
 const f=fixture(temp,{native:true,diskSpace:()=>free}),r=await f.api.openDroneLocalFiles(id(2));
 const asset={...f.asset,name:'flight.srt'};
 await assert.rejects(r.preserve('TELEMETRY',asset),/drone_file_invalid/);
 await assert.rejects(r.preserve('VIDEO',asset),/drone_file_invalid/);
 assert.equal(f.rows().length,0);
 const retained=f.seedLegacyTelemetry();
 const original=f.rows()[0].payload;
 free+=retained.size+55;
 await assert.rejects(r.rehash(retained.key),/drone_file_storage_low/);
 assert.equal(f.rows()[0].payload,original);assert.equal(f.nativeCalls.length,0);
 assert.ok(fs.existsSync(fileURLToPath(retained.uri)),'keep complete source for recovery');r.close();
}));

test('Cold local recovery reselects and preserves bytes using only the secure owner cache',withTestFixture('drone-files', async temp => {
 const f=fixture(temp);let r=await f.api.openDroneLocalFiles(id(2));const saved=await r.preserve('VIDEO',f.asset);r.close();f.reopen();f.cacheLocal();f.cold();
 r=await f.api.openLocalDroneFiles(id(2));assert.equal((await r.list())[0].key,saved.key);
 const another=await r.preserve('VIDEO',f.asset);assert.equal(another.checksumSha256,saved.checksumSha256);
 await assert.rejects(f.api.openDroneFileReader(another),'local read scope cannot dispatch byte transport');
 f.change();await assert.rejects(r.list(),/session_changed/);r.close();assert.equal(f.rows().length,2);
}));
test('New video reports copy and hash stages and READY follows durable plaintext metadata',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{native:true}),r=await f.api.openDroneLocalFiles(id(2)),events=[];let readyPayload;
 const saved=await r.preserve('VIDEO',f.asset,event=>{events.push(event);if(event.stage==='READY')readyPayload=JSON.parse(f.rows()[0].payload);});
 assert.deepEqual(events.map(e=>e.stage).filter((stage,i,stages)=>i===0||stage!==stages[i-1]),['CHECK','PROVENANCE','COPY','PUBLISH','HASH','PERSIST','READY']);
 assert.ok(events.every(e=>e.elapsedMs>=0&&e.stageMs>=0&&e.name===f.asset.name&&e.size===4));
 assert.equal(saved.vault,undefined);
 assert.equal(readyPayload.storagePolicy,'PRIVATE_PLAINTEXT_V1');
 assert.equal(readyPayload.checksumSha256,saved.checksumSha256);
 await r.preserve('VIDEO',f.asset,()=>{throw Error('observer');});r.close();
}));

for(const outcome of ['ready','error','session','close'])test('Measured copy progress remains presentation-only and releases sampling: '+outcome,withTestFixture('drone-files',async temp=>{
 const timers=new Set(),events=[];
 const f=fixture(temp,{timers:{setInterval(fn,ms){assert.ok(ms>=250);timers.add(fn);return fn;},clearInterval(fn){timers.delete(fn);}}});
 const r=await f.api.openDroneLocalFiles(id(2));let enter,finish,target;
 const entered=new Promise(resolve=>enter=resolve),pending=new Promise(resolve=>finish=resolve);
 f.copy(async(from,to)=>{target=to;enter();await pending;if(outcome==='error')throw Error('copy_failed');fs.copyFileSync(from,to);});
 const preparing=r.preserve('VIDEO',f.asset,event=>{events.push(event);if(event.copyBytes===2)throw Error('observer');});
 await entered;
 const sample=()=>[...timers].forEach(fn=>fn());
 assert.equal(timers.size,1);sample();assert.equal(events.at(-1).copyBytes,0);
 fs.writeFileSync(target,Buffer.from([1,2]));sample();assert.equal(events.at(-1).copyBytes,2);
 assert.equal(events.at(-1).source,'DEVICE');assert.equal(events.at(-1).stage,'COPY');
 assert.equal(JSON.parse(f.rows()[0].payload).checksumSha256,null);
 const count=events.length;
 if(outcome==='session')f.change(id(1),'new');
 if(outcome==='close')r.close();
 if(['session','close'].includes(outcome)){sample();assert.equal(timers.size,0);assert.equal(events.length,count);}
 finish();
 if(outcome==='ready'){
  const saved=await preparing;assert.equal(saved.checksumSha256,'9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
  assert.equal(events.at(-1).stage,'READY');assert.equal(events.find(e=>e.copyBytes===4).stage,'COPY');
 }else{
  await assert.rejects(preparing,outcome==='error'?/copy_failed/:/session_changed/);
  assert.ok(!events.some(e=>e.stage==='READY'));assert.equal(JSON.parse(f.rows()[0].payload).checksumSha256,null);
 }
 assert.equal(timers.size,0);const finalCount=events.length;sample();assert.equal(events.length,finalCount);r.close();
}));
test('Failed copy never emits ready; interrupted bytes remain discoverable',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2)),events=[];
 f.copy(()=>{throw Error('ENOSPC');});
 await assert.rejects(r.preserve('VIDEO',f.asset,e=>events.push(e.stage)),/ENOSPC/);
 assert.ok(events.includes('COPY'));assert.ok(!events.includes('READY'));assert.equal(f.rows().length,1);r.close();
}));
test('Cold recovery cannot attach a file without the exact cached task source',withTestFixture('drone-files', async temp => {
 const f=fixture(temp);f.cold();const r=await f.api.openLocalDroneFiles(id(2));
 await assert.rejects(r.preserve('VIDEO',f.asset),/cached_task_missing/);assert.equal(f.rows().length,0);r.close();
}));
test('Drone private copy and immutable ownership survive restart/relogin without upload or fake checksum',withTestFixture('drone-files', async temp => {
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',f.asset);r.close();
 assert.equal(fs.readFileSync(fileURLToPath(saved.uri)).toString('hex'),'01020304');
 const payload=f.rows()[0].payload;f.reopen();f.change(id(1),'B');
 const next=await f.api.openDroneLocalFiles(id(2)),files=await next.list();
 assert.equal(files.length,1);assert.equal(files[0].availability,'LOCAL_READY');assert.equal(files[0].session,JSON.stringify([id(1),'A']));
 assert.equal(files[0].checksumSha256,'9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');assert.equal(f.rows()[0].payload,payload);next.close();
}));
test('Drone missing/partial copy is retained for recovery and never marked VERIFIED',withTestFixture('drone-files', async temp => {
 for(const partial of [false,true]){
  const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2));f.copy(async(from,to)=>{if(partial)fs.writeFileSync(to,Buffer.from([1]));throw Error('disk full');});
  await assert.rejects(r.preserve('VIDEO',f.asset));assert.equal(f.rows().length,1);r.close();f.reopen();
  const next=await f.api.openDroneLocalFiles(id(2)),rows=await next.list();assert.equal(rows[0].availability,partial?'INCOMPLETE':'MISSING');assert.equal(rows[0].checksumSha256,null);next.close();
 }
}));
test('Drone file history stays isolated by actor/environment/task; late copy cannot enter new session',withTestFixture('drone-files', async temp => {
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2));f.copy(async(from,to)=>{fs.copyFileSync(from,to);f.change(id(1),'B');});
 await assert.rejects(r.preserve('VIDEO',f.asset),/drone_file_session_changed/);assert.equal(f.rows().length,1);r.close();
 for(const [actor,env,task] of [[id(8),'https://fixture.test',id(2)],[id(1),'https://other.test',id(2)],[id(1),'https://fixture.test',id(9)]]){
  f.change(actor,'B',env);const next=await f.api.openDroneLocalFiles(task);assert.equal((await next.list()).length,0);next.close();
 }
}));
test('Drone rejects wrong task ownership, unsafe URI and invalid/changed source sizes without deleting history',withTestFixture('drone-files', async temp => {
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2));
 for(const asset of [{...f.asset,uri:'https://external.test/file.mp4'},{...f.asset,size:5},{...f.asset,name:'not-video.txt'}])await assert.rejects(r.preserve('VIDEO',asset));
 assert.equal(f.rows().length,0);f.task.operatorId=id(8);await assert.rejects(r.preserve('VIDEO',f.asset));assert.equal(f.rows().length,0);r.close();
}));

test('Drone local preservation rejects MP4 above the BE limit before writing metadata',withTestFixture('drone-files', async temp => {
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2)),size=8*1024**3+1;
 f.sourceSize(size);f.copy(async()=>assert.fail('must not copy'));
 await assert.rejects(r.preserve('VIDEO',{...f.asset,size}),/drone_file_size_invalid/);
 assert.equal(f.rows().length,0);r.close();
}));
test('Drone stream hashing matches SHA-256 vector across an odd final chunk',withTestFixture('drone-files', async temp => {
 const f=fixture(temp);fs.writeFileSync(f.source,Buffer.from('abc'));const r=await f.api.openDroneLocalFiles(id(2));
 const saved=await r.preserve('VIDEO',{...f.asset,size:3});
 assert.equal(saved.checksumSha256,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');r.close();
}));

test('Operator hashes large local files in bounded native reads and closes the handle',withTestFixture('drone-files', async temp => {
 let reads=0,closed=0;
 const f=fixture(temp, {configureFile(File){
  File.prototype.readableStream=function(){throw Error('default 1KB stream must not be used');};
  File.prototype.open=function(){const bytes=fs.readFileSync(fileURLToPath(this.uri));let offset=0;return {
   readBytes:async length=>{assert.ok(length<=256*1024);reads++;const chunk=Uint8Array.from(bytes.subarray(offset,offset+length));offset+=chunk.length;return chunk;},close(){closed++;}
  };};
 }});
 const bytes=Buffer.alloc(700003);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
 fs.writeFileSync(f.source,bytes);const r=await f.api.openDroneLocalFiles(id(2));
 const saved=await r.preserve('VIDEO',{...f.asset,size:bytes.length});
 assert.equal(saved.checksumSha256,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
 assert.equal(reads,3);assert.equal(closed,1);r.close();
}));

test('Operator stops checksum reads on session change and keeps the unhashed file',withTestFixture('drone-files', async temp => {
 let f,reads=0,closed=0;
 f=fixture(temp, {configureFile(File){
  File.prototype.readableStream=function(){throw Error('default stream must not be used');};
  File.prototype.open=function(){return {readBytes:async()=>{reads++;f.change(id(8),'other');return Uint8Array.from([1,2]);},close(){closed++;}};};
 }});
 const r=await f.api.openDroneLocalFiles(id(2));
 await assert.rejects(r.preserve('VIDEO',f.asset),/drone_file_session_changed/);
 assert.equal(reads,1);assert.equal(closed,1);assert.equal(JSON.parse(f.rows()[0].payload).checksumSha256,null);r.close();
}));

test('Operator uses native SHA-256 when available and ignores a digest returned after session change', withTestFixture('drone-files', async temp => {
 const checksum = '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a';
 let answer = () => checksum.toUpperCase();
 const f = fixture(temp, {configureFile(File) {
  File.prototype.open = () => { throw Error('must not read video into JS to hash it'); };
  File.prototype.digest = async algorithm => {
   assert.equal(algorithm, 'SHA-256');
   return answer();
  };
 }});
 const r = await f.api.openDroneLocalFiles(id(2));
 try {
  assert.equal((await r.preserve('VIDEO', f.asset)).checksumSha256, checksum);
  answer = () => 'invalid';
  await assert.rejects(r.preserve('VIDEO', f.asset), /checksum_invalid/);
  answer = () => { f.change(id(8), 'other'); return checksum; };
  await assert.rejects(r.preserve('VIDEO', f.asset), /session_changed/);
  assert.equal(f.rows().filter(row => JSON.parse(row.payload).checksumSha256 === null).length, 2);
 } finally {
  r.close();
 }
}));

test('Operator native range reader handles short reads and rejects invalid bounds',withTestFixture('drone-files', async temp => {
 const f=fixture(temp),r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',f.asset);
 const read=await f.api.openDroneFileReader(saved);
 assert.deepEqual(Array.from(await read(1,3)),[2,3,4]);
 for(const [offset,length] of [[-1,2],[0,0],[3,2],[0,65*1024**2]])await assert.rejects(read(offset,length));
 fs.writeFileSync(fileURLToPath(saved.uri),Buffer.from([1]));await assert.rejects(read(0,2),/size_changed/);r.close();
}));

test('Operator multipart range reads also bound each native call to 256 KiB',withTestFixture('drone-files', async temp => {
 let reads=0;
 const f=fixture(temp, {configureFile(File){File.prototype.open=function(){const bytes=fs.readFileSync(fileURLToPath(this.uri));let offset=0;return {
  get offset(){return offset;},set offset(value){offset=value;},
  readBytes:async length=>{assert.ok(length<=256*1024);reads++;const part=Uint8Array.from(bytes.subarray(offset,offset+length));offset+=part.length;return part;},close(){}
 };};}});
 const bytes=Buffer.alloc(700003);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;fs.writeFileSync(f.source,bytes);
 const r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',{...f.asset,size:bytes.length});reads=0;
 const read=await f.api.openDroneFileReader(saved);assert.equal(reads,3);
 reads=0;
 assert.deepEqual(Buffer.from(await read(13,600000)),bytes.subarray(13,600013));assert.equal(reads,3);r.close();
}));

test('Operator resumes checksum from retained bytes after restart without another copy',withTestFixture('drone-files', async temp => {
 const f=fixture(temp,{native:true}),r=await f.api.openDroneLocalFiles(id(2));const saved=await r.preserve('VIDEO',f.asset);r.close();
 const row=f.rows()[0],record=JSON.parse(row.payload);record.checksumSha256=null;
 const disk=temp.openDatabase(path.join(path.dirname(fileURLToPath(saved.uri)),'..','draft.db'));
 disk.prepare('UPDATE local_draft SET payload=? WHERE id=?').run(JSON.stringify(record),row.id);disk.close();
 f.reopen();f.offline();f.copy(()=>{throw Error('must not copy again');});
 const restored=await f.api.openDroneLocalFiles(id(2));const hashed=await restored.rehash(saved.key);
 assert.equal(hashed.checksumSha256,saved.checksumSha256);assert.equal(hashed.uri,saved.uri);assert.equal(f.rows().length,1);
 assert.equal(hashed.storagePolicy,'PRIVATE_PLAINTEXT_V1');assert.equal(hashed.vault,undefined);assert.deepEqual(f.nativeCalls,[]);
 await assert.rejects(restored.rehash(id(99)),/unavailable/);restored.close();
}));

test('Operator can preserve a new file offline from an already downloaded assignment after restart',withTestFixture('drone-files', async temp => {
 const f=fixture(temp);let r=await f.api.openDroneLocalFiles(id(2));await r.preserve('VIDEO',f.asset);r.close();
 f.reopen();f.offline();r=await f.api.openDroneLocalFiles(id(2));const saved=await r.preserve('VIDEO',f.asset);
 assert.ok(saved.checksumSha256);assert.equal((await r.list()).length,2);assert.equal(saved.taskVersion,f.task.version);r.close();
}));


test('A historical video vault uses authenticated ranges and survives source loss and relogin',withTestFixture('drone-files', async temp => {
 const f=fixture(temp, {native:true}),r=await f.api.openDroneLocalFiles(id(2));
 const saved=await f.seedLegacyVideo(await r.preserve('VIDEO',f.asset));
 assert.equal(saved.vault.role,'DRONE_OPERATOR');
 assert.equal(f.nativeCalls.filter(c=>c[0]==='seal').length,1);
 fs.unlinkSync(fileURLToPath(saved.uri));r.close();f.reopen();f.change(id(1),'B');
 const next=await f.api.openDroneLocalFiles(id(2));
 assert.equal((await next.list())[0].availability,'LOCAL_READY');
 assert.deepEqual(Array.from(await readRange(f,saved,1,3)),[2,3,4]);next.close();
}));

test('New Operator video hashes at custody and before transfer, then reads plaintext ranges',withTestFixture('drone-files',async temp=>{
 let separateDigests=0;
 const f=fixture(temp,{native:true,configureFile:File=>{
  File.prototype.digest=async function(){
   separateDigests++;
   return require('node:crypto').createHash('sha256').update(fs.readFileSync(fileURLToPath(this.uri))).digest('hex');
  };
 }}),r=await f.api.openDroneLocalFiles(id(2));
 const saved=await r.preserve('VIDEO',f.asset);
 assert.equal(separateDigests,1);
 const read=await f.api.openDroneFileReader(saved);
 assert.equal(separateDigests,2);
 const bytes=Buffer.concat([Buffer.from(await read(0,2)),Buffer.from(await read(2,2))]);
 assert.equal(separateDigests,2);
 assert.deepEqual(Buffer.from(bytes),fs.readFileSync(f.source));
 assert.equal(saved.checksumSha256,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
 assert.equal(JSON.parse(f.rows()[0].payload).storagePolicy,'PRIVATE_PLAINTEXT_V1');
 assert.deepEqual(f.nativeCalls,[]);
 r.close();
}));

test('Rehash of retained telemetry cannot publish invalid vault metadata or a result from a superseded session',withTestFixture('drone-files',async temp=>{
 const options={native:true},f=fixture(temp,options),r=await f.api.openDroneLocalFiles(id(2));
 const record=f.seedLegacyTelemetry();
 for(const sealMetadata of [{sizeBytes:record.size+1},{checksumSha256:'invalid'},{version:2},{assetId:id(9)}]){
  options.sealMetadata=sealMetadata;
  await assert.rejects(r.rehash(record.key),/media_source_changed/);
 }
 options.sealMetadata=undefined;options.onSeal=()=>f.change(id(1),'new-session');
 await assert.rejects(r.rehash(record.key),/session_changed/);
 assert.deepEqual(JSON.parse(f.rows()[0].payload),record);
 assert.ok(fs.existsSync(fileURLToPath(record.uri)));
 r.close();
}));

test('A retained SRT can be restored and its AES bytes read after the plaintext is absent',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{native:true}),record=f.seedLegacyTelemetry(),bytes=fs.readFileSync(fileURLToPath(record.uri));
 let r=await f.api.openDroneLocalFiles(id(2));
 const sealed=await r.rehash(record.key);
 assert.equal(sealed.key,record.key);assert.equal(sealed.uri,record.uri);assert.ok(sealed.vault);
 fs.unlinkSync(fileURLToPath(record.uri));r.close();f.reopen();f.change(id(1),'B');
 r=await f.api.openDroneLocalFiles(id(2));
 const [restored]=await r.list();
 assert.equal(restored.availability,'LOCAL_READY');assert.equal(restored.kind,'TELEMETRY');
 assert.deepEqual(Buffer.from(await readRange(f,restored,0,restored.size)),bytes);
 assert.equal((await r.rehash(restored.key)).vault.assetId,sealed.vault.assetId);
 assert.equal(f.nativeCalls.filter(([operation])=>operation==='seal').length,1);r.close();
}));

test('A missing or corrupt legacy vault fails closed even with the original plaintext present',withTestFixture('drone-files', async temp => {
 const options={native:true},f=fixture(temp, options),r=await f.api.openDroneLocalFiles(id(2));
 const saved=await f.seedLegacyVideo(await r.preserve('VIDEO',f.asset));
 options.readError=true;await assert.rejects(readRange(f,saved,0,4),/key_unavailable/);
 await assert.rejects(r.rehash(saved.key),/key_unavailable/);
 options.readError=false;f.vaults.delete(saved.vault.assetId);
 await assert.rejects(readRange(f,saved,0,4));
 await assert.rejects(r.list());
 assert.deepEqual(JSON.parse(f.rows()[0].payload).vault,saved.vault);
 assert.ok(fs.existsSync(fileURLToPath(saved.uri)));r.close();
}));

test('Operator legacy rehash seals retained source once without changing journal identity',withTestFixture('drone-files', async temp => {
 const f=fixture(temp, {native:true}),r=await f.api.openDroneLocalFiles(id(2)),saved=await f.seedLegacyVideo(await r.preserve('VIDEO',f.asset),false);
 const migrated=await r.rehash(saved.key);assert.ok(migrated.vault);
 assert.equal(migrated.key,saved.key);assert.equal(migrated.uri,saved.uri);assert.equal(migrated.checksumSha256,saved.checksumSha256);
 const count=f.nativeCalls.filter(c=>c[0]==='seal').length;
 await r.rehash(saved.key);assert.equal(f.nativeCalls.filter(c=>c[0]==='seal').length,count);r.close();
}));


test('Encrypted Operator multipart reads stay bounded and stop on a live session change',withTestFixture('drone-files', async temp => {
 const options={native:true},f=fixture(temp, options),bytes=Buffer.alloc(2200007,7);
 fs.writeFileSync(f.source,bytes);const r=await f.api.openDroneLocalFiles(id(2));
 const saved=await f.seedLegacyVideo(await r.preserve('VIDEO',{...f.asset,size:bytes.length}));
 assert.deepEqual(Buffer.from(await readRange(f,saved,17,2100000)),bytes.subarray(17,2100017));
 assert.ok(f.nativeCalls.filter(c=>c[0]==='read').every(c=>c[1]<=1024*1024));
 options.onRead=()=>f.change(id(1),'changed');
 await assert.rejects(readRange(f,saved,0,4),/session_changed/);r.close();
}));

test('Encrypted file reference cannot change owner, checksum or size independently of its upload source',withTestFixture('drone-files', async temp => {
 const f=fixture(temp, {native:true}),r=await f.api.openDroneLocalFiles(id(2)),saved=await f.seedLegacyVideo(await r.preserve('VIDEO',f.asset));
 for(const change of [{actor:id(9)},{environment:'https://other.test'},{role:'REPORTER'},{sizeBytes:5},{checksumSha256:'ab'.repeat(32)}])
  await assert.rejects(readRange(f,{...saved,vault:{...saved.vault,...change}},0,4),/reference_invalid/);
 r.close();
}));

test('A restored private video with an equal-size replacement is blocked without changing its checksum',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{native:true,watch:false,configureFile(File){
  // Simulate metadata that survives replacement or lacks useful precision.
  Object.defineProperties(File.prototype,{
   modificationTime:{value:1000},
   creationTime:{value:1000},
  });
 }});
 let r=await f.api.openDroneLocalFiles(id(2));
 const saved=await r.preserve('VIDEO',f.asset);
 r.close();f.reopen();f.change(id(1),'B');r=await f.api.openDroneLocalFiles(id(2));
 const [restored]=await r.list();
 assert.deepEqual(Array.from(await readRange(f,restored,0,4)),[1,2,3,4]);
 const persisted=f.rows()[0].payload;
 fs.writeFileSync(fileURLToPath(restored.uri),Buffer.from([4,3,2,1]));
 await assert.rejects(f.api.openDroneFileReader(restored),/content_changed/);
 await assert.rejects(r.rehash(saved.key),/content_changed/);
 assert.equal(f.rows()[0].payload,persisted);
 assert.deepEqual(f.nativeCalls,[]);
 r.close();
}));

test('A silent same-size and same-timestamp rewrite fails SHA-256 before transfer',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{configureFile(File){
  Object.defineProperties(File.prototype,{modificationTime:{value:1000},creationTime:{value:1000}});
 }});
 const r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',f.asset);
 const original=f.rows()[0].payload;
 fs.writeFileSync(fileURLToPath(saved.uri),Buffer.from([4,3,2,1]));
 // No watch event was delivered before the upload opens its reader.
 await assert.rejects(f.api.openDroneFileReader(saved),/content_changed/);
 assert.equal(f.watchers.size,0);assert.equal(f.rows()[0].payload,original);
 r.close();
}));

test('Opening a reader after returning to foreground checks bytes with or without watch support',withTestFixture('drone-files',async temp=>{
 for(const watch of [true,false]){
  const f=fixture(temp,{watch,configureFile(File){
   Object.defineProperties(File.prototype,{modificationTime:{value:1000},creationTime:{value:1000}});
  }});
  const r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',f.asset);
  f.appState('background');
  fs.writeFileSync(fileURLToPath(saved.uri),Buffer.from([4,3,2,1]));
  f.appState('active');
  await assert.rejects(f.api.openDroneFileReader(saved),/content_changed/);
  r.close();
 }
}));

test('Fresh private video fits without vault space; a read detects a changed or missing file before transport',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{native:true,diskSpace:64*1024**2+4});
 const r=await f.api.openDroneLocalFiles(id(2)),saved=await r.preserve('VIDEO',f.asset);
 const read=await f.api.openDroneFileReader(saved),local=fileURLToPath(saved.uri);
 fs.writeFileSync(local,Buffer.from([4,3,2,1]));
 fs.utimesSync(local,new Date(2000),new Date(2000));
 await assert.rejects(read(0,4),/content_changed/);
 await assert.rejects(f.api.openDroneFileReader(saved),/content_changed/);
 fs.unlinkSync(local);
 await assert.rejects(read(0,4),/size_changed/);
 assert.equal((await r.list())[0].availability,'MISSING');
 assert.deepEqual(f.nativeCalls,[]);
 r.close();
}));

test('A retained SHA-256 does not authorize different bytes under another private file key',withTestFixture('drone-files',async temp=>{
 const f=fixture(temp,{configureFile(File){
  Object.defineProperties(File.prototype,{modificationTime:{value:1000},creationTime:{value:1000}});
 }});
 const r=await f.api.openDroneLocalFiles(id(2));
 const saved=await r.preserve('VIDEO',f.asset);
 const nextKey=id(99);
 saved.uri=saved.uri.replace(saved.key,nextKey);
 saved.key=nextKey;
 fs.writeFileSync(fileURLToPath(saved.uri),Buffer.from([4,3,2,1]));
 await assert.rejects(f.api.openDroneFileReader(saved),/content_changed/);
 r.close();
}));
