const {test} = require('node:test');
const assert = require('node:assert/strict');
const {screen} = require('./helpers/roadfe-screen.cjs');
const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
for (const name of ['AppHeader', 'ReporterHeader']) {
  test(name + ' presents one compact title and dated subtitle without a second brand banner', () => {
    const s = screen('src/components/' + name + '.tsx', { exportName:name,
      props:{title:'Chào Huy!', subtitle:'Thứ 3, 15/12'} });
    s.render();
    const title = s.nodes().filter(n=>n.props.accessibilityRole==='header');
    assert.equal(title.length, 1);
    assert.equal(title[0].props.children[0], 'Chào Huy!');
    assert.equal(flatten(title[0].props.style).fontSize,22);
    assert.ok(s.nodes().some(n=>n.type==='Text' && n.props.children.includes('Thứ 3, 15/12')));
    assert.ok(!s.nodes().some(n=>n.type==='ImageBackground'));
    s.unmount();
  });
}
test('Shared dock leaves side gutters and has an explicit selected state on the full touch target',()=>{
  const s=screen('src/components/BottomNav.tsx',{exportName:'BottomNav',props:{tabs:[{label:'Hồ sơ',route:'/profile',icon:'person'}],activeRoute:'/profile'}});
  s.render();
  const bar=flatten(s.nodes()[0].props.style);
  assert.equal(bar.marginHorizontal,12);
  assert.equal(bar.marginBottom,8);
  const active=s.nodes().find(n=>n.props.accessibilityRole==='tab');
  assert.ok(flatten(active.props.style).minHeight>=48);
  assert.equal(active.props.accessibilityState.selected,true);
  assert.ok(flatten(active.props.style).backgroundColor);
  s.unmount();
});

test('Only a connected notification action can appear on the shared header',()=>{
  const s=screen('src/components/AppHeader.tsx',{exportName:'AppHeader',props:{subtitle:'Tải clip'}});
  s.render();
  assert.equal(s.nodes().filter(n=>n.props.accessibilityLabel==='Thông báo').length,0);
  s.unmount();
});
test('Failed map offers one real retry instead of inactive overlay controls',()=>{
  const s=screen('src/components/map/RoadGuardMapLibre.tsx',{exportName:'RoadGuardMapLibre',props:{interactive:true,markers:[]},modules:{'react-native-webview':{WebView:'WebView'}}});
  s.render();
  s.nodes().find(n=>n.type==='WebView').props.onError();
  s.render();
  assert.deepEqual(s.nodes().filter(n=>n.props.accessibilityRole==='button').map(n=>n.props.accessibilityLabel),['Thử tải lại bản đồ']);
  s.unmount();
});

test('Operator MapLibre receives literal paint colors when the web palette uses custom properties',()=>{
  const ts=require('typescript'),vm=require('node:vm'),fs=require('node:fs');
  function load(file,deps={}){
    const exports={};
    const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    vm.runInNewContext(js,{exports,document:{},require:n=>deps[n]});
    return exports;
  }
  const tokens=load('src/design-tokens.ts');
  const safety=load('src/components/map/mapWebViewSafety.ts');
  const map=load('src/components/map/mapDocumentHtml.ts',{'../../design-tokens':tokens,'./mapWebViewSafety':safety});
  const html=map.buildRoadGuardMapHtml({appearance:'operator',initialPadding:{top:24,right:24,bottom:24,left:24},markers:[],edgeLines:[[[106,10],[106.1,10.2]]]});
  assert.match(html,/edge-lines-layer/);
  assert.doesNotMatch(html,/var\(--rg-/);
  assert.match(html,/'line-color': '#b83c08'/i);
});
