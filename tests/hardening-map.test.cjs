const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const malicious='</script><img src=x onerror=alert(1)>\u2028\u2029';
function map(props={}){const hits=[];const s=screen('src/components/map/RoadGuardMapLibre.tsx',{exportName:'RoadGuardMapLibre',props:{markers:[{id:"x'\"",title:malicious,label:malicious,coordinate:[106,10]}],onMarkerPress:id=>hits.push(id),...props},modules:{'./MapControlsBelow':{MapControlsBelow:'MapControlsBelow'},'react-native-webview':{WebView:'WebView'}}});s.render();return {s,hits,web:s.nodes().find(n=>n.type==='WebView').props};}
test('HARDEN map hostile text cannot terminate script or create markup',()=>{const {web}=map();assert.ok(!web.source.html.includes(malicious));assert.ok(!web.source.html.includes('setHTML('));assert.ok(!web.source.html.includes('innerHTML'));assert.ok(web.source.html.includes('textContent'));});
test('HARDEN map bridge accepts only current marker and trusted local document',()=>{const {web,hits}=map();const send=(data,url='about:blank')=>web.onMessage({nativeEvent:{data:JSON.stringify(data),url}});send({type:'MARKER_CLICK',id:'foreign'});send({type:'MARKER_CLICK',id:"x'\""},'https://evil.example');send({type:'MARKER_CLICK',id:"x'\""});assert.deepEqual(hits,["x'\""]);web.onMessage({nativeEvent:{data:'{broken',url:'about:blank'}});});
test('HARDEN map top level navigation never opens arbitrary external URLs',()=>{const {web}=map();assert.equal(typeof web.onShouldStartLoadWithRequest,'function');for(const url of ['https://evil.example','javascript:alert(1)','file:///secret','https://unpkg.com/'])assert.equal(web.onShouldStartLoadWithRequest({url,isTopFrame:true}),false);assert.equal(web.onShouldStartLoadWithRequest({url:'about:blank',isTopFrame:true}),true);});
test('HARDEN map ignores invalid coordinates and reports unavailable honest fallback',()=>{const {s,web}=map({markers:[{id:'bad',title:'bad',coordinate:[NaN,100]}]});assert.ok(!web.source.html.includes('"id":"bad"'));web.onError();s.render();assert.ok(!JSON.stringify(s.nodes()).includes('Cầu Bà Lát'));});
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

test('Selected route framing excludes distant markers on load and recenter, while default retains both',()=>{
 for(const fitTo of ['route','all']){
  const {web}=map({fitTo,markers:[{id:'access',title:'Access',coordinate:[108,11]}],routeCoordinates:[[106,10],[106.01,10.02]]});
  const fitted=[],errors=[];
  class Bounds{constructor(){this.points=[];}extend(p){this.points.push(p);return this;}}
  class Map{on(event,fn){if(event==='load')fn();}addSource(){}addLayer(){}fitBounds(b){fitted.push(b.points);}}
  const element=()=>({style:{},appendChild(){},addEventListener(){}});
  class Popup{setDOMContent(){return this;}}
  class Marker{setLngLat(){return this;}setPopup(){return this;}addTo(){return this;}}
  const window={ReactNativeWebView:{postMessage:m=>errors.push(m)}};
  vm.runInNewContext(web.source.html.match(/<script>\s*([\s\S]*?)<\/script>/)[1],{window,document:{createElement:element},maplibregl:{Map,LngLatBounds:Bounds,Popup,Marker}});
  assert.equal(errors.length,0);window.recenter();assert.equal(fitted.length,2);
  for(const points of fitted)assert.equal(JSON.stringify(points),fitTo==='route'?'[[106,10],[106.01,10.02]]':'[[108,11],[106,10],[106.01,10.02]]');
 }
});

test('Map reload starts a fresh WebView even when no error has been reported',()=>{
 const {s}=map();
 const current=()=>s.nodes().find(n=>n.type==='WebView');
 const oldKey=current().props.key;
 s.nodes().find(n=>n.props?.accessibilityLabel==='Thử tải lại bản đồ').props.onPress();s.render();
 assert.notEqual(current().props.key,oldKey);
});

test('Map WebView failure shows fallback and retry creates a fresh document',()=>{
 const {s,web}=map();const oldKey=web.key;
 web.onError();s.render();
 assert.equal(s.nodes().some(n=>n.type==='WebView'),false);
 s.nodes().find(n=>n.props?.accessibilityLabel==='Thử tải lại bản đồ').props.onPress();s.render();
 assert.equal(s.nodes().some(n=>n.type==='WebView'),true);
 assert.notEqual(s.nodes().find(n=>n.type==='WebView').props.key,oldKey);
});
test('Map route without markers fits and recenters to all route points',()=>{
 const {web}=map({markers:[],routeCoordinates:[[106,10],[106.01,10.02]]});const fitted=[],errors=[];
 const script=web.source.html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
 const window={ReactNativeWebView:{postMessage:m=>errors.push(m)}};
 class Bounds{constructor(){this.points=[];}extend(p){this.points.push(p);return this;}}
 class Map{on(event,fn){if(event==='load')fn();}addSource(){}addLayer(){}fitBounds(b){fitted.push(b.points);}flyTo(){throw Error('unexpected default center');}}
 vm.runInNewContext(script,{window,maplibregl:{Map,LngLatBounds:Bounds}});
 assert.equal(errors.length,0);window.recenter();assert.equal(fitted.length,2);
 for(const points of fitted)assert.equal(JSON.stringify(points),'[[106,10],[106.01,10.02]]');
});
test('HARDEN installed WebView whitelist wrapper never calls Linking for rejected navigation',async()=>{
 const {web}=map(),opened=[],decisions=[];const module={exports:{}};
 const source=ts.transpileModule(fs.readFileSync('node_modules/react-native-webview/src/WebViewShared.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 vm.runInNewContext(source,{module,exports:module.exports,console,require:n=>n==='escape-string-regexp'?require(n):n==='react-native'?{Linking:{canOpenURL:async u=>{opened.push(u);return true;},openURL:u=>opened.push(u)}}:{}});
 const handler=module.exports.createOnShouldStartLoadWithRequest((ok,url)=>decisions.push([ok,url]),web.originWhitelist,web.onShouldStartLoadWithRequest);
 for(const url of ['https://evil.example','javascript:alert(1)','file:///private','intent://app','about:blank'])handler({nativeEvent:{url,lockIdentifier:1,isTopFrame:true}});
 await new Promise(r=>setImmediate(r));assert.deepEqual(opened,[]);assert.deepEqual(decisions.map(d=>d[0]),[false,false,false,false,true]);
});


test('Raster failure keeps map overlays mounted and clears after a successful tile load', () => {
 const {s, web} = map();
 const send = (data, url = 'about:blank') => web.onMessage({nativeEvent:{data:JSON.stringify(data),url}});
 const warning = () => s.nodes().some(n => n.type === 'Text' && n.props.children.flat(Infinity).join('') === 'Lỗi tải nền bản đồ');
 send({type:'BASEMAP_FAILED'}, 'https://unpkg.com/'); s.render(); assert.equal(warning(), false);
 send({type:'BASEMAP_FAILED', detail:'extra'}); s.render(); assert.equal(warning(), false);
 send({type:'BASEMAP_FAILED'}); s.render();
 assert.equal(warning(), true);
 assert.ok(s.nodes().some(n => n.type === 'WebView'));
 send({type:'BASEMAP_RECOVERED'}); s.render(); assert.equal(warning(), false);
 send({type:'BASEMAP_FAILED'}); s.render();
 s.nodes().find(n => n.props?.accessibilityLabel === 'Thử tải lại bản đồ').props.onPress();
 s.render(); assert.equal(warning(), false);
});

test('MapLibre bridge distinguishes raster tile failures from unrelated source errors', () => {
 const {web} = map();
 const handlers = new Map();
 const messages = [];
 class MapLibre { on(name, callback) { handlers.set(name, callback); } }
 const script = web.source.html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(script, {
  window:{ReactNativeWebView:{postMessage:message => messages.push(JSON.parse(message).type)}},
  maplibregl:{Map:MapLibre},
 });
 const tile = {};
 handlers.get('error')({sourceId:'route-source',tile});
 handlers.get('idle')();
 assert.deepEqual(messages, []);
 handlers.get('error')({sourceId:'google-streets',tile});
 handlers.get('idle')();
 assert.deepEqual(messages, ['BASEMAP_FAILED']);
 handlers.get('sourcedata')({sourceId:'google-streets',sourceDataType:'metadata'});
 handlers.get('idle')();
 assert.deepEqual(messages, ['BASEMAP_FAILED']);
 handlers.get('sourcedata')({sourceId:'google-streets',tile});
 handlers.get('idle')();
 assert.deepEqual(messages, ['BASEMAP_FAILED', 'BASEMAP_RECOVERED']);
});

test('Reporter footer replaces the overlay, controls the map and recovers from WebView errors',()=>{
 const {s,web}=map({controlsPlacement:'below'});
 const footer=()=>s.nodes().find(n=>n.type==='MapControlsBelow')?.props;
 const commands=[];
 web.ref.current={injectJavaScript:js=>commands.push(js)};
 assert.equal(s.nodes().some(n=>n.props.accessibilityLabel==='Phóng to'),false);
 footer().onLayerChange('streets');assert.equal(commands.length,0);
 footer().onLayerChange('satellite');footer().onRecenter();footer().onZoomOut();footer().onZoomIn();
 assert.deepEqual(commands.map(js=>js.split(' ')[0]),['window.setLayerType','window.recenter','window.zoomOut','window.zoomIn']);
 s.render();assert.equal(footer().layer,'satellite');
 web.onMessage({nativeEvent:{data:JSON.stringify({type:'BASEMAP_FAILED'}),url:'about:blank'}});s.render();
 footer().basemapError.onRetry();s.render();assert.equal(footer().basemapError,undefined);
 web.onError();s.render();assert.equal(footer(),undefined);
 s.nodes().find(n=>n.props.accessibilityLabel==='Thử tải lại bản đồ').props.onPress();s.render();assert.ok(footer());
 const original=map().s.nodes();assert.ok(original.some(n=>n.props.accessibilityLabel==='Phóng to'));
 assert.equal(original.some(n=>n.type==='MapControlsBelow'),false);
});
