const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
test('Registration password starts hidden and toggles without changing its value or dispatching',()=>{
 const s=screen('app/(auth)/register.tsx');s.render();
 const password=()=>s.nodes().find(n=>n.type==='InputField'&&n.props.label==='Mật khẩu');
 assert.equal(password().props.secureTextEntry,true);
 password().props.onChangeText('fixture-password');s.render();
 const toggle=()=>password().props.trailingAction;
 assert.equal(toggle().props.accessibilityLabel,'Hiện mật khẩu');toggle().props.onPress();s.render();
 assert.equal(password().props.secureTextEntry,false);assert.equal(password().props.value,'fixture-password');
 assert.equal(toggle().props.accessibilityLabel,'Ẩn mật khẩu');toggle().props.onPress();s.render();
 assert.equal(password().props.secureTextEntry,true);assert.equal(s.h.calls.length,0);s.unmount();
});

test('Registration identifies invalid fields before dispatch and clears corrected errors',async()=>{
 const s=screen('app/(auth)/register.tsx');s.render();
 const submit=()=>s.nodes().find(n=>n.type==='Button'&&n.props.title==='Đăng ký và nhận mã xác thực');
 assert.notEqual(submit().props.disabled,true);
 submit().props.onPress();await s.flush();
 const field=label=>s.nodes().find(n=>n.type==='InputField'&&n.props.label===label);
 for(const label of ['Họ và tên','Email','Mật khẩu'])assert.ok(field(label).props.error,label);
 s.input('Họ và tên','QA Sandbox');assert.equal(field('Họ và tên').props.error,undefined);
 s.input('Email','invalid');assert.ok(field('Email').props.error);
 s.input('Email','qa@example.test');assert.equal(field('Email').props.error,undefined);
 s.input('Mật khẩu','   ');assert.ok(field('Mật khẩu').props.error);
 s.input('Mật khẩu','123');assert.equal(field('Mật khẩu').props.error,undefined,'server retains password policy authority');
 s.input('Mật khẩu','Qa-fixture-123');assert.equal(field('Mật khẩu').props.error,undefined);
 assert.equal(s.h.calls.length,0);s.unmount();
});
