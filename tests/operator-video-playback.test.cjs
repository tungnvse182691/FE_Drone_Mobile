const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

function cacheFixture(options={}) {
  const events=[],listeners=new Set();let valid=true,reads=0;
  const file={fileId:'video-id',sizeBytes:options.size??5,checksumSha256:options.preview?'a'.repeat(64):'fixture-hash'};
  const preview={status:'READY',profile:'silent-h264-1080-half-v2',sourceVideoFileId:file.fileId,sourceChecksumSha256:file.checksumSha256,
    checksumSha256:'b'.repeat(64),sizeBytes:3,mediaType:'video/mp4',contentPath:'https://untrusted.invalid/video',...options.preview};
  const mod={exports:{}};
  const deps={
    'expo-crypto':{randomUUID:()=> 'test-preview'},
    'expo/fetch':{fetch:async (uri,init)=>{
      events.push(['probe',uri,init]);
      await options.duringProbe?.(init.signal);
      const isPreview=uri.endsWith('/preview/content');
      const status=(isPreview?options.previewRangeStatus:options.probeStatus)??206;
      const size=isPreview?preview.sizeBytes:file.sizeBytes;
      const headers=new Map([['content-type','video/mp4'],['content-range',options.contentRange??`bytes 0-0/${size}`],['content-length',String(status===206?1:size)],['etag',options.etag??`"${preview.checksumSha256}"`]]);
      let consumed=false;
      return {status,headers,body:{getReader:()=>({
        read:async()=>{events.push(['probe-read']);if(consumed)return {done:true};consumed=true;return {done:false,value:new Uint8Array(options.probeBytes??1)};},
        releaseLock(){}
      })}};
    }},
    '../store/auth':{useAuthStore:{getState:()=>({token:'secret-test-bearer'}),subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}}},
    './client':{apiClient:{defaults:{baseURL:'http://192.168.1.2:18181/api/v1'},get:async (path,config)=>{
      events.push(['metadata',path]);assert.equal(config.signal.aborted,false);
      if(options.metadataTimeout)throw {code:'ECONNABORTED'};
      const status=options.metadataStatus??200;
      if(!config.validateStatus(status))throw {response:{status}};
      return {status,data:preview};
    }}},
    './operatorVideoReadback':{operatorVideoGuard:()=>({check(){if(!valid)throw Error('session changed');},close(){}}),readOperatorVideos:async()=>{
      if(++reads===2&&options.denyAfter)throw {response:{status:403}};
      return {videos:[{...file,checksumSha256:reads===2&&options.changed?'changed':file.checksumSha256}]};
    }},
    'expo-file-system/legacy':{
      getFreeDiskStorageAsync:async()=>options.freeBytes??16*1024**3,
      cacheDirectory:'file:///ios-or-android-cache/',deleteAsync:async uri=>events.push(['delete',uri]),makeDirectoryAsync:async()=>{},
      writeAsStringAsync:async()=>{},getInfoAsync:async()=>({exists:true,isDirectory:false,size:options.actualSize??file.sizeBytes}),
      createDownloadResumable:(url,uri,config,progress)=>({cancelAsync:async()=>events.push(['cancel']),downloadAsync:async()=>{
        events.push(['download',url,config]);await options.duringDownload?.(()=>{valid=false;listeners.forEach(f=>f());},progress);
        progress({totalBytesWritten:options.written??file.sizeBytes,totalBytesExpectedToWrite:options.expected??file.sizeBytes});
        if(options.interrupted)throw Error('network interrupted');
        return {status:options.status??200,headers:{'Content-Type':options.mime??'video/mp4'}};
      }}),
    },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/operatorVideoCache.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {module:mod,exports:mod.exports,setTimeout,clearTimeout,AbortController,require:n=>deps[n]});
  const call=(method,signal,onProgress=()=>{},original)=>mod.exports[method]('scope','task','project','dataset',file.fileId,signal??new AbortController().signal,onProgress,original);
  return {events,listeners,readCount:()=>reads,api:mod.exports,open:signal=>call('downloadOperatorVideo',signal),play:(signal,onProgress,original)=>call('openOperatorVideo',signal,onProgress,original)};
}

test('verified byte range opens a Bearer progressive source with no disk writes and detaches once',async()=>{
  const h=cacheFixture({size:19*1024**2}),lease=await h.play();
  const probe=h.events[0];
  assert.equal(probe[2].headers.Range,'bytes=0-0');assert.equal(probe[2].redirect,'error');
  assert.equal(lease.videoUri,probe[1]);assert.equal(lease.streamHeaders.Authorization,'Bearer secret-test-bearer');
  assert.ok(!lease.videoUri.includes('secret-test-bearer'));
  const stop=lease.attachPlayer(()=>h.events.push(['detach']));await lease.dispose();stop();await lease.dispose();
  assert.deepEqual(h.events.map(e=>e[0]),['probe','probe-read','probe-read','detach']);assert.equal(h.listeners.size,0);
});

test('server ignoring Range cancels the probe body, falls back once and reports unknown transfer size without a fake percentage',async()=>{
  const h=cacheFixture({probeStatus:200,expected:-1}),progress=[],lease=await h.play(undefined,p=>progress.push(p));
  assert.ok(h.events[0][2].signal.aborted);assert.ok(!h.events.some(e=>e[0]==='probe-read'));
  assert.equal(h.events.filter(e=>e[0]==='download').length,1);
  assert.equal(h.readCount(),2,'reuse the authorized file before download and revalidate it afterward');
  assert.deepEqual(progress,[null,100]);
  assert.match(lease.videoUri,/^file:/);await lease.dispose();
});

test('READY preview streams the smaller authorized representation with its strong ETag and an explicit original option',async()=>{
  const h=cacheFixture({preview:{}});
  const lease=await h.play();
  assert.equal(lease.isPreview,true);
  assert.equal(lease.videoUri,'http://192.168.1.2:18181/api/v1/files/video-id/preview/content');
  assert.equal(lease.streamHeaders['If-Match'],`"${'b'.repeat(64)}"`);
  assert.deepEqual(h.events.map(e=>e[0]),['metadata','probe','probe-read','probe-read']);
  await lease.dispose();
  const original=await h.play(undefined,undefined,true);
  assert.match(original.videoUri,/\/files\/video-id\/content$/);
  assert.equal(h.events.filter(e=>e[0]==='metadata').length,1);
  await original.dispose();
});

test('missing, processing, or changed preview falls back to original only when original Range is authorized',async()=>{
  for(const opts of [{metadataStatus:404},{metadataStatus:503},{metadataTimeout:true},{preview:{status:'PROCESSING'}},{previewRangeStatus:409},{previewRangeStatus:412},{previewRangeStatus:200}]){
    const h=cacheFixture({preview:{},...opts}), lease=await h.play();
    assert.match(lease.videoUri,/\/files\/video-id\/content$/);
    assert.ok(!h.events.some(e=>e[0]==='download'));
    await lease.dispose();
  }
});

test('denied or mismatched preview never supplies a source or falls back',async()=>{
  for(const opts of [{metadataStatus:401},{metadataStatus:403},{previewRangeStatus:403},{preview:{sourceChecksumSha256:'stale'}},{etag:'"unexpected"'}]){
    const h=cacheFixture({preview:{},...opts});
    await assert.rejects(h.play());
    assert.ok(!h.events.some(e=>e[0]==='download'||e[0]==='probe'&&e[1].endsWith('/files/video-id/content')));
  }
});

test('access denied, malformed range and oversized probe body never start playback or fallback',async()=>{
  for(const opts of [{probeStatus:401},{probeStatus:403},{probeStatus:416},{contentRange:'bytes 0-0/100'},{probeBytes:2}]){
    const h=cacheFixture(opts);
    await assert.rejects(h.play());
    assert.ok(!h.events.some(e=>e[0]==='download'));assert.equal(h.listeners.size,0);
  }
});

test('cancel during probe aborts the request, keeps disk untouched and allows retry',async()=>{
  const controller=new AbortController();let first=true;
  const h=cacheFixture({duringProbe:signal=>{if(first){first=false;controller.abort();assert.ok(signal.aborted);}}});
  await assert.rejects(h.play(controller.signal));
  assert.deepEqual(h.events.map(e=>e[0]),['probe']);
  const lease=await h.play();await lease.dispose();
});

test('local video lease detaches native player before deleting its cache, disposal is idempotent',async()=>{
  const h=cacheFixture(),lease=await h.open();
  assert.match(lease.videoUri,/^file:.*\/video\.mp4$/);
  const detach=lease.attachPlayer(()=>h.events.push(['detach']));
  await lease.dispose();detach();await lease.dispose();
  assert.deepEqual(h.events.map(e=>e[0]),['delete','download','detach','delete']);
  assert.throws(()=>lease.attachPlayer(()=>{}));
  assert.equal(h.listeners.size,0);
});

test('one player/cache at a time; next download cannot delete a mounted player file',async()=>{
  const h=cacheFixture(),lease=await h.open();
  const detach=lease.attachPlayer(()=>h.events.push(['detach']));
  await assert.rejects(h.open(),/busy/);
  detach();await lease.dispose();const next=await h.open();await next.dispose();
  assert.equal(h.events.filter(e=>e[0]==='detach').length,1);
});

test('download uses LAN-configured endpoint and Bearer header without leaking token into URI',async()=>{
  const h=cacheFixture(),lease=await h.open(),download=h.events.find(e=>e[0]==='download');
  assert.equal(download[1],'http://192.168.1.2:18181/api/v1/files/video-id/content');
  assert.equal(download[2].headers.Authorization,'Bearer secret-test-bearer');
  assert.ok(!lease.videoUri.includes('secret-test-bearer'));await lease.dispose();
});

test('authorized videos larger than 256 MB can be downloaded without reading bytes into JS memory',async()=>{
  for(const size of [256*1024**2+1,8*1024**3]){
    const h=cacheFixture({size});const lease=await h.open();
    assert.ok(h.events.some(e=>e[0]==='download'));await lease.dispose();
  }
});
test('insufficient device storage rejects before starting the download',async()=>{
  const h=cacheFixture({size:300*1024**2,freeBytes:100*1024**2});
  await assert.rejects(h.open(),/operator_video_storage_insufficient/);
  assert.ok(!h.events.some(e=>e[0]==='download'));assert.equal(h.listeners.size,0);
});
test('active large download can exceed three minutes; stalled download is still cancelled',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const h=cacheFixture({size:300*1024**2,duringDownload:async(_,progress)=>{
    for(let i=1;i<=4;i++){
      t.mock.timers.tick(120000);
      progress({totalBytesWritten:i*1024**2,totalBytesExpectedToWrite:300*1024**2});
      assert.ok(!h.events.some(e=>e[0]==='cancel'));
    }
  }});
  const lease=await h.open();await lease.dispose();
  const stalled=cacheFixture({duringDownload:async()=>t.mock.timers.tick(180001)});
  await assert.rejects(stalled.open(),/operator_video_cancelled/);
  assert.ok(stalled.events.some(e=>e[0]==='cancel'));
});
for(const options of [{expected:6},{written:6},{actualSize:4},{mime:'text/html'},{status:401},{status:403},{status:404},{denyAfter:true},{changed:true},{interrupted:true},{duringDownload:async invalidate=>invalidate()}]) {
  test('rejects invalid/unauthorized/interrupted preview '+JSON.stringify(options),async()=>{
    const h=cacheFixture(options);await assert.rejects(h.open());assert.equal(h.listeners.size,0);
    assert.ok(h.events.filter(e=>e[0]==='delete').every(e=>e[1].startsWith('file:///ios-or-android-cache/roadguard-operator-video-preview-v1/')));
    const recovered=cacheFixture();const lease=await recovered.open();await lease.dispose();
  });
}

test('cancel during download prevents a lease and allows manual retry',async()=>{
  const controller=new AbortController();let first=true;
  const h=cacheFixture({duringDownload:async()=>{if(first){first=false;controller.abort();}}});
  await assert.rejects(h.open(controller.signal));const lease=await h.open();await lease.dispose();
});

module.exports={cacheFixture};

const {screen}=require('./helpers/roadfe-screen.cjs');
function previewFixture(props={}) {
  const callbacks={},calls=[];let detach;
  const player={status:'loading',playing:false,duration:0,currentTime:0,
    pause:()=>calls.push('pause'),replace:source=>calls.push(['replace',source])};
  const lease=props.lease??{videoUri:'file:///private/preview/video.mp4',attachPlayer:f=>{detach=f;return()=>{f();detach=undefined;};}};
  const ui=screen('src/components/drone/VideoPreview.tsx',{exportName:'VideoPreview',props:{lease,...props},modules:{
    'expo-video':{VideoView:'VideoView',useVideoPlayer:(source,setup,options)=>{assert.equal(source.uri,lease.videoUri);if(lease.streamHeaders){assert.equal(source.headers,lease.streamHeaders);assert.equal(source.contentType,'progressive');assert.equal(source.useCaching,false);}assert.equal(options?.seekBackwardIncrement,5);assert.equal(options?.seekForwardIncrement,5);setup(player);return player;}},
  },moduleFactories:{expo:({react})=>({useEvent:(instance,name,initial)=>{
    const [value,setValue]=react.useState(initial??null);
    react.useEffect(()=>{callbacks[name]=setValue;return()=>delete callbacks[name];},[name]);
    return value;
  }})}});
  ui.render();return {...ui,player,calls,close:()=>detach?.(),emit:async(name,event)=>{callbacks[name](event);await ui.flush();}};
}
test('native preview waits for readiness, never autoplays, reports real duration/progress and first frame',async()=>{
  const ui=previewFixture();assert.ok(!ui.calls.includes('play'));
  await ui.emit('sourceLoad',{duration:30});await ui.emit('statusChange',{status:'readyToPlay'});
  await ui.emit('timeUpdate',{currentTime:12});await ui.emit('playingChange',{isPlaying:true});
  ui.nodes().find(n=>n.type==='VideoView').props.onFirstFrameRender();await ui.flush();
  assert.match(JSON.stringify(ui.nodes()),/0:12 \/ 0:30/);assert.match(JSON.stringify(ui.nodes()),/Đã hiển thị hình/);
  const view=ui.nodes().find(n=>n.type==='VideoView');assert.equal(view.props.nativeControls,true);assert.equal(view.props.fullscreenOptions.enable,true);
  ui.close();assert.deepEqual(ui.calls.slice(-2),['pause',['replace',null]]);ui.unmount();
});
test('decoder/corrupt-source errors replace the black player with an alert and do not leak native file paths',async()=>{
  for(const message of ['decoder unsupported mp4v','corrupt file:///private/secret/video.mp4']){
    const ui=previewFixture();await ui.emit('statusChange',{status:'error',error:{message}});
    assert.ok(!ui.nodes().some(n=>n.type==='VideoView'));
    assert.ok(ui.nodes().some(n=>n.props.accessibilityRole==='alert'));
    assert.doesNotMatch(JSON.stringify(ui.nodes()),/secret|decoder unsupported/);
    assert.ok(ui.calls.includes('pause'));ui.unmount();
  }
});

test('dedicated viewer expands the same native player without launching another Android Activity',()=>{
 const ui=previewFixture({expanded:true,immersive:true});
 const view=ui.nodes().find(n=>n.type==='VideoView');
 assert.equal(view.props.fullscreenOptions.enable,false);assert.equal(view.props.nativeControls,true);assert.equal(view.props.style.flex,1);
 assert.ok(!ui.nodes().some(n=>n.props.accessibilityLiveRegion==='polite'));ui.unmount();
});

test('initial readiness timeout never expires a previously ready video during seek buffering',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const ui=previewFixture();
  await ui.emit('statusChange',{status:'readyToPlay'});
  await ui.emit('statusChange',{status:'loading'});
  t.mock.timers.tick(21000);ui.render();
  assert.ok(ui.nodes().some(n=>n.type==='VideoView'));
  assert.ok(!ui.nodes().some(n=>n.props.accessibilityRole==='alert'));
  ui.unmount();
});

test('default dedicated viewer fills available viewport with contain scaling for both landscape and portrait videos',()=>{
 const ui=previewFixture({expanded:true});const view=ui.nodes().find(n=>n.type==='VideoView');
 assert.equal(view.props.style.flex,1);assert.equal(view.props.style.aspectRatio,undefined);assert.equal(view.props.contentFit,'contain');
 assert.equal(view.props.fullscreenOptions.enable,false);
 const mute=ui.nodes().find(n=>n.props.accessibilityLabel==='Tắt âm thanh');assert.ok(mute,'dedicated viewer exposes mute toggle without duplicating native controls');
 mute.props.onPress();assert.equal(ui.player.muted,true);
 ui.unmount();
});

test('native streaming viewer preserves the full frame for landscape, portrait and 4:3 tracks across viewport sizes',async()=>{
 const ui=previewFixture({expanded:true,lease:{videoUri:'https://fixture.test/content',streamHeaders:{Authorization:'Bearer fixture'},attachPlayer:()=>()=>{}}});
 const layout=()=>ui.nodes().find(n=>n.props.onLayout).props.onLayout;
 const video=()=>ui.nodes().find(n=>n.type==='VideoView');
 try {
  for(const [width,height] of [[1920,1080],[1080,1920],[1200,900]]){
   await ui.emit('sourceLoad',{availableVideoTracks:[{size:{width,height}}]});
   for(const [w,h] of [[360,600],[640,320]]){
    layout()({nativeEvent:{layout:{width:w,height:h}}});await ui.flush();
    const {style,contentFit}=video().props;
    assert.equal(contentFit,'contain');
    assert.ok(style.width<=w&&style.height<=h);
    const full=Math.min(w/width,h/height);
    assert.ok(style.width+0.01>=width*full&&style.height+0.01>=height*full);
   }
  }
 } finally { ui.unmount(); }
});

test('dedicated viewer keeps loading, metadata reporting, and error retry without duplicating ready native controls',async()=>{
 let retried=0,meta=null;
 const ui=previewFixture({expanded:true,onRetry:()=>{retried++;},onMetadata:m=>{meta=m;}});
 try {
  assert.ok(ui.nodes().some(n=>n.props.accessibilityLiveRegion==='polite'));
  await ui.emit('sourceLoad',{duration:95,availableVideoTracks:[{size:{width:1080,height:1920}}]});
  await ui.emit('statusChange',{status:'readyToPlay'});
  assert.deepEqual({...meta},{durationSeconds:95,width:1080,height:1920});
  assert.ok(ui.nodes().some(n=>n.type==='VideoView'));
  assert.ok(!ui.nodes().some(n=>n.props.accessibilityLiveRegion==='polite'));
  await ui.emit('statusChange',{status:'error',error:{message:'decode failed'}});
  assert.ok(ui.nodes().some(n=>n.props.accessibilityRole==='alert'));
  const retryBtn=ui.nodes().find(n=>n.props.accessibilityLabel==='Thử phát lại video');assert.ok(retryBtn);
  retryBtn.props.onPress();assert.equal(retried,1);
 } finally { ui.unmount(); }
});
