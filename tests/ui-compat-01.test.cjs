// Hook/structure checks only. Native text and glyph rendering need device evidence.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const flatten=value=>Object.assign({},...[value].flat(Infinity).filter(Boolean));

test('shared button wraps long labels while preserving loading and disabled semantics',()=>{
 let pressed=0;
 const props={variant:'primary',title:'Tiếp tục bản đang gửi và kiểm tra thông tin đã lưu',icon:'icon',onPress:()=>pressed++};
 const s=screen('src/components/Button.tsx',{exportName:'Button',props});
 s.render();
 const label=s.nodes().find(n=>n.type==='Text');
 assert.equal(label.props.allowFontScaling,undefined);
 assert.equal(label.props.numberOfLines,undefined);
 assert.equal(flatten(label.props.style).flexShrink,1);
 const button=()=>s.nodes().find(n=>n.type==='Pressable');
 assert.equal(button().props.accessibilityLabel,props.title);
 button().props.onPress();assert.equal(pressed,1);
 props.loading=true;s.render();
 assert.equal(button().props.disabled,true);assert.equal(button().props.accessibilityState.busy,true);
 assert.ok(s.nodes().some(n=>n.type==='ActivityIndicator'));
 props.loading=false;props.disabled=true;s.render();assert.equal(button().props.disabled,true);
 s.unmount();
});

test('dock preserves exact routes, selected tab and spoken labels for all role appearances',()=>{
 for(const appearance of ['default','crew','reporter']){
  const nav=[];const tabs=[{route:'/one',label:'Trang chủ',icon:'home'},{route:'/two',label:'Hàng đợi và lịch sử',icon:'history',activeRoutes:['/two','/two/detail']}];
  const s=screen('src/components/BottomNav.tsx',{exportName:'BottomNav',props:{tabs,activeRoute:'/two/detail',appearance,onNavigate:r=>nav.push(r)}});
  s.render();const buttons=s.nodes().filter(n=>n.props.accessibilityRole==='tab');
  assert.deepEqual(buttons.map(n=>n.props.accessibilityLabel),tabs.map(t=>t.label));
  assert.deepEqual(buttons.map(n=>n.props.accessibilityState.selected),[false,true]);
  buttons.forEach(n=>n.props.onPress());assert.deepEqual(nav,['/one','/two']);s.unmount();
 }
});

test('Reporter header retains full brand at user text size and working back action',()=>{
 let back=0;const s=screen('src/components/ReporterHeader.tsx',{exportName:'ReporterHeader',props:{title:'Bổ sung thông tin phản ánh',onBack:()=>back++}});
 s.render();const brand=s.nodes().find(n=>n.type==='Text'&&String(n.props.children).replace(/\s+/g,' ')==='BÊ TÔNG HOÀNG HẢI');
 assert.equal(brand.props.adjustsFontSizeToFit,undefined);assert.equal(brand.props.numberOfLines,undefined);
 s.nodes().find(n=>n.props.accessibilityLabel==='Quay lại').props.onPress();assert.equal(back,1);s.unmount();
});

test('Crew header balances the full brand under action pressure and preserves all actions',()=>{
 const dimensions={width:360,height:800,scale:2,fontScale:1.15};
 const events=[];const props={subtitle:'Công việc',onNotifications:()=>events.push('notifications')};
 const s=screen('src/components/AppHeader.tsx',{exportName:'AppHeader',props,
  moduleFactories:{'react-native':({modules})=>({...modules['react-native'],useWindowDimensions:()=>dimensions})},
  modules:{'expo-router':{useRouter:()=>({push:r=>events.push(r),canGoBack:()=>true,back:()=>events.push('back')})}}});
 s.h.changeAuth({role:'REPAIR_CREW'});s.render();
 const brand=()=>s.nodes().find(n=>n.type==='Text'&&String(n.props.children).replace(/\s+/g,' ')==='BÊ TÔNG HOÀNG HẢI');
 assert.equal(String(brand().props.children),'BÊ TÔNG HOÀNG HẢI');
 assert.equal(brand().props.adjustsFontSizeToFit,undefined);
 assert.equal(brand().props.numberOfLines,undefined);assert.equal(brand().props.allowFontScaling,undefined);
 for(const label of ['Thông báo','Trang cá nhân'])s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();
 assert.deepEqual(events,['notifications','/(crew)/profile']);
 Object.assign(dimensions,{width:430,fontScale:1});s.render();assert.equal(String(brand().props.children),'BÊ TÔNG HOÀNG HẢI');
 props.showBack=true;props.onBack=()=>events.push('custom-back');Object.assign(dimensions,{width:320,fontScale:1.3});s.render();
 s.nodes().find(n=>n.props.accessibilityLabel==='Quay lại').props.onPress();assert.equal(events.at(-1),'custom-back');
 assert.equal(s.h.calls.length,0);s.unmount();
});

test('input keeps real value, change and focus handlers with unit and multiline error',()=>{
 const calls=[];const props={label:'Kích thước thực tế',value:'12.5',unit:'m²',multiline:true,error:'Kiểm tra số đo',onChangeText:v=>calls.push(v),onFocus:()=>calls.push('focus')};
 const s=screen('src/components/InputField.tsx',{exportName:'InputField',props});s.render();
 const input=s.nodes().find(n=>n.type==='TextInput');assert.equal(input.props.value,'12.5');
 assert.equal(input.props.multiline,true);assert.equal(input.props.allowFontScaling,undefined);
 input.props.onFocus();input.props.onChangeText('13');assert.deepEqual(calls,['focus','13']);s.unmount();
});
