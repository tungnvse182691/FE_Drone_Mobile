const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
function layout(pathname){
 const s=screen('app/(reporter)/_layout.tsx',{modules:{'expo-router':{Stack:'Stack',usePathname:()=>pathname,useRouter:()=>({push(){}})},'../../src/components/BottomNav':{BottomNav:'BottomNav'}}});s.render();
 const props=s.nodes().find(n=>n.type==='BottomNav').props;
 const nav=screen('src/components/BottomNav.tsx',{exportName:'BottomNav',props});nav.render();
 const selected=nav.nodes().filter(n=>n.props.accessibilityRole==='tab'&&n.props.accessibilityState.selected);
 const labels=selected.map(n=>n.props.children.flat(Infinity).find(c=>c?.type==='Text').props.children[0]);
 nav.unmount();s.unmount();return labels;
}
const routes={home:'Trang chủ',report:'Gửi phản ánh','report-detail':'Phản ánh','report-supplement':'Phản ánh',track:'Phản ánh',feedback:'Phản ánh',uploads:'Gửi phản ánh',account:'Tài khoản',profile:'Tài khoản'};
for(const [route,label] of Object.entries(routes))for(const prefix of ['/','/(reporter)/'])test('NAV-01 exact '+prefix+route+' selects '+label,()=>assert.deepEqual(layout(prefix+route),[label]));
for(const route of ['report-detail-extra','reporter','track-extra','profile-extra','uploads-extra'])test('NAV-01 unknown lookalike '+route+' never matches a tab',()=>assert.deepEqual(layout('/'+route),[]));
for(const group of ['crew','drone'])test('NAV-01 shared BottomNav preserves every declared '+group+' route exactly',()=>{
 const s=screen('app/('+group+')/_layout.tsx',{modules:{'expo-router':{Stack:'Stack',usePathname:()=>'/home',useNavigation:()=>({})},'../../src/navigation/operatorTabNavigation':{operatorTabAction:()=>null},'../../src/components/BottomNav':{BottomNav:'BottomNav'},'../../src/hooks/useFastTrackP1AutoSync':{useFastTrackP1AutoSync:()=>{}}}});s.render();
 const {tabs}=s.nodes().find(n=>n.type==='BottomNav').props;
 for(const tab of tabs)for(const activeRoute of tab.activeRoutes??tab.activePrefixes??[tab.route]){
  const nav=screen('src/components/BottomNav.tsx',{exportName:'BottomNav',props:{tabs,activeRoute}});nav.render();
  const nodes=nav.nodes().filter(n=>n.props.accessibilityRole==='tab');assert.equal(nodes.filter(n=>n.props.accessibilityState.selected).length,1);assert.equal(nodes[tabs.indexOf(tab)].props.accessibilityState.selected,true);nav.unmount();
 }s.unmount();
});

for (const fontScale of [1, 1.4]) {
  test('Reporter dock aligns equal tabs at 320dp and font scale ' + fontScale, () => {
    const labels = ['Trang chủ', 'Gửi phản ánh', 'Phản ánh', 'Tài khoản'];
    const tabs = labels.map((label, index) => ({ label, icon: 'home', route: '/reporter/' + index }));
    const s = screen('src/components/BottomNav.tsx', {
      exportName: 'BottomNav', props: { tabs, activeRoute: tabs[2].route, appearance: 'reporter' },
      moduleFactories: { 'react-native': ({ modules }) => ({
        ...modules['react-native'], useWindowDimensions: () => ({ width: 320, fontScale }),
      }) },
    });
    s.render();
    const flatten = styles => Object.assign({}, ...[styles].flat(Infinity).filter(Boolean));
    const buttons = s.nodes().filter(n => n.props.accessibilityRole === 'tab');
    assert.deepEqual(buttons.map(n => n.props.accessibilityLabel), labels);
    assert.equal(buttons[2].props.accessibilityState.selected, true);
    for (const button of buttons) {
      const [glyph, label] = button.props.children;
      assert.equal(flatten(button.props.style).flex, 1);
      assert.equal(flatten(button.props.style).justifyContent, 'flex-start');
      assert.equal(flatten(glyph.props.style).height, 28);
      assert.equal(flatten(label.props.style).fontSize, 12);
      assert.equal(label.props.numberOfLines, undefined);
      assert.notEqual(label.props.allowFontScaling, false);
    }
    s.unmount();
  });
}

for(const path of ['/capture','/(reporter)/capture'])test('Retired path selects no tab '+path,()=>assert.deepEqual(layout(path),[]));
