const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,screen,deferred,otpParams,otpIntent}=require('./helpers/roadfe-screen.cjs');
const rate=(seconds,headers={})=>({response:{status:429,data:{code:'rate_limited',retryAfterSeconds:seconds,correlationId:'qa-ref'},headers}});
const load=()=>harness().load('src/api/authRateLimit.ts');

test('G06 rate envelope uses top-level body first and strict header fallback',()=>{
 const {authRateLimit}=load();
 assert.equal(authRateLimit(rate(17,{'Retry-After':'90'}),1000).retryAt,18000);
 for(const bad of [undefined,null,-1,0,'17',NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER])
  assert.equal(authRateLimit(rate(bad,{'Retry-After':'23'}),1000).retryAt,24000);
 assert.equal(authRateLimit(rate(undefined,{get:n=>n.toLowerCase()==='retry-after'?'12':undefined}),1000).retryAt,13000);
 assert.equal(authRateLimit(rate(undefined,{'Retry-After':'Thu, 01 Jan 1970 00:02:00 GMT',Date:'Thu, 01 Jan 1970 00:01:00 GMT'}),1000).retryAt,61000);
 for(const value of ['bad','-1','Infinity','1.2',{},undefined])assert.equal(authRateLimit(rate(undefined,{'retry-after':value}),1000).retryAt,null);
 assert.equal(authRateLimit({response:{status:429,data:{code:'registration_otp_attempts_exceeded'},headers:{'retry-after':'60'}}}),null);
 assert.equal(authRateLimit({response:{status:401,data:{code:'rate_limited',retryAfterSeconds:60}}}),null);
});

test('G06 cooldown is action/environment scoped, latest reply replaces deadline, diagnostics omit secrets',()=>{
 const r=load(),first=rate(10); first.config={data:{password:'private',otp:'private'},headers:{Authorization:'private'}};
 r.captureAuthFailure('login','env',first,1000);
 assert.equal(r.authCooldownUntil('login','env'),11000);
 assert.equal(r.authCooldownUntil('verify','env'),0);assert.equal(r.authCooldownUntil('login','other'),0);
 r.captureAuthFailure('login','env',first,9000);assert.equal(r.authCooldownUntil('login','env'),11000);
 r.captureAuthFailure('login','env',rate(2),10000);assert.equal(r.authCooldownUntil('login','env'),12000);
 assert.deepEqual(JSON.parse(JSON.stringify(r.authDiagnostics()))[0],{endpoint:'/auth/android/login',occurredAt:new Date(1000).toISOString(),status:429,code:'rate_limited',correlationId:'qa-ref'});
 assert.doesNotMatch(JSON.stringify(r.authDiagnostics()),/private|Authorization|password|otp/);
});

test('G06 login rate keeps form, guards double tap and does not logout or lock recovery',async t=>{
 const wait=deferred();let calls=0;
 const s=screen('app/(auth)/index.tsx',{login:()=>{calls++;return wait.promise;}});t.after(()=>s.unmount());s.render();await s.flush();
 s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-value');
 const press=s.nodes().find(n=>n.props.title==='Đăng nhập').props.onPress,pending=press();press();assert.equal(calls,1);
 wait.reject(rate(27));await pending;await s.flush();
 assert.ok(s.nodes().some(n=>n.props.title==='Thử lại sau 27 giây'&&n.props.disabled));
 assert.equal(s.nodes().find(n=>n.props.label==='Mật khẩu').props.value,'synthetic-value');
 assert.equal(s.nodes().find(n=>n.props.title==='Quên mật khẩu?').props.disabled,false);
 assert.equal(s.nav.length,0);assert.equal(s.h.getAuth().token,null);s.unmount();
});

const button=(s,title)=>s.nodes().find(n=>n.props.title===title);
const field=(s,label)=>s.nodes().find(n=>n.props.label===label);
const registerTitle='Đăng ký và nhận mã xác thực';
function registration(t,api){
 const s=screen('app/(auth)/register.tsx',{api});t.after(()=>s.unmount());s.render();
 s.input('Họ và tên','Fixture');s.input('Email','fixture@example.test');s.input('Mật khẩu','synthetic-value');return s;
}

test('G06 countdown ticks by deadline, resumes, survives navigation and never auto sends',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});
 let callback,removed=0,cleared=0,calls=0;const timers=new Map();
 const options={login:async()=>{calls++;throw rate(calls===1?5:11);},
  timers:{setInterval:fn=>{const id=Symbol();timers.set(id,fn);return id;},clearInterval:id=>{timers.delete(id);cleared++;}},
  moduleFactories:{'react-native':({modules})=>({...modules['react-native'],AppState:{addEventListener:(_,fn)=>{callback=fn;return{remove(){removed++;}};}}})}};
 let s=screen('app/(auth)/index.tsx',options);t.after(()=>s.unmount());s.render();await s.flush();
 s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-value');
 await s.press('Đăng nhập');await s.flush();assert.ok(button(s,'Thử lại sau 5 giây'));assert.equal(timers.size,1);
 t.mock.timers.setTime(102000);[...timers.values()].forEach(fn=>fn());await s.flush();assert.ok(button(s,'Thử lại sau 3 giây'));assert.equal(timers.size,1);
 const h=s.h;s.unmount();assert.equal(timers.size,0);assert.ok(removed>0&&cleared>0);
 s=screen('app/(auth)/index.tsx',{...options,harness:h});s.render();await s.flush();assert.ok(button(s,'Thử lại sau 3 giây'));
 callback('background');t.mock.timers.setTime(106000);callback('active');await s.flush();assert.ok(button(s,'Đăng nhập'));assert.equal(calls,1);assert.equal(timers.size,0);
 s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-value');
 await s.press('Đăng nhập');await s.flush();assert.ok(button(s,'Thử lại sau 11 giây'));assert.equal(calls,2);
});

test('G06 late 429 after unmount retains only cooldown and cannot navigate or authenticate',async t=>{
 const d=deferred(),s=screen('app/(auth)/index.tsx',{login:()=>d.promise});s.render();await s.flush();
 s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-value');const pending=s.press('Đăng nhập');
 s.unmount();d.reject(rate(19));await pending;assert.equal(s.nav.length,0);assert.equal(s.h.getAuth().token,null);
 const next=screen('app/(auth)/index.tsx',{harness:s.h});t.after(()=>next.unmount());next.render();await next.flush();assert.ok(button(next,'Thử lại sau 19 giây'));
});

for(const failure of [rate(undefined,{'Retry-After':'bad'}),{response:{status:429,data:{code:'other_business_limit'}}}])
test('G06 malformed/unknown login 429 retains form and offers manual retry without fake countdown',async t=>{
 let calls=0;const s=screen('app/(auth)/index.tsx',{login:async()=>{calls++;throw failure;}});t.after(()=>s.unmount());s.render();await s.flush();
 s.input('Email hoặc Số điện thoại','fixture@example.test');s.input('Mật khẩu','synthetic-value');await s.press('Đăng nhập');await s.flush();
 assert.equal(field(s,'Mật khẩu').props.value,'synthetic-value');assert.equal(button(s,'Đăng nhập').props.disabled,false);assert.equal(calls,1);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Không kết nối được|Thử lại sau \d+ giây/);
});

test('G06 fresh registration 429 retains every field, double tap is one dispatch and retry is manual',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});const d=deferred();let calls=0;
 const s=registration(t,{registerReporterReal:()=>{calls++;return d.promise;}});await s.flush();
 const press=button(s,registerTitle).props.onPress,pending=press();await press();d.reject(rate(8));await pending;await s.flush();
 assert.equal(calls,1);for(const [label,value]of [['Họ và tên','Fixture'],['Email','fixture@example.test'],['Mật khẩu','synthetic-value']])assert.equal(field(s,label).props.value,value);
 const retry=button(s,'Thử lại sau 8 giây');assert.equal(retry.props.disabled,true);await retry.props.onPress();assert.equal(calls,1);
 t.mock.timers.setTime(109000);s.render();await s.flush();assert.ok(button(s,registerTitle));assert.equal(calls,1);assert.equal(s.nav.length,0);
});

test('G06 uncertain registration then 429 keeps original key/body and live context until manual replay',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});const calls=[];
 const s=registration(t,{registerReporterReal:async(input,key)=>{calls.push({input:JSON.stringify(input),key});if(calls.length===1)throw Error('transport');if(calls.length===2)throw rate(7);return otpIntent();}});await s.flush();
 await s.press(registerTitle);await s.flush();await s.press('Kiểm tra lần đăng ký trước');await s.flush();
 assert.equal(button(s,'Thử lại sau 7 giây').props.disabled,true);t.mock.timers.setTime(108000);s.render();await s.flush();assert.equal(calls.length,2);
 await s.press('Kiểm tra lần đăng ký trước');await s.flush();assert.equal(calls.length,3);assert.deepEqual(calls[2],calls[0]);assert.equal(s.nav.length,1);
});

for(const action of ['verify','resend'])test(`G06 OTP ${action} rate blocks only that action, retains code/context`,async t=>{
 const api=action==='verify'?{verifyReporterOtpReal:async()=>{throw rate(13);}}:{resendReporterOtpReal:async()=>{throw rate(13);}};
 const s=screen('app/(auth)/otp-verify.tsx',{params:otpParams(),api});t.after(()=>s.unmount());s.render();await s.flush();
 s.nodes().find(n=>n.props.testID==='otp-input').props.onChangeText('012345');s.render();
 await s.press(action==='verify'?'Xác nhận OTP':'Gửi lại mã xác thực');await s.flush();
 assert.equal(s.nodes().find(n=>n.props.testID==='otp-input').props.value,'012345');assert.equal(s.nav.length,0);
 assert.equal(button(s,action==='verify'?'Thử lại sau 13 giây':'Gửi lại sau 13 giây').props.disabled,true);
 assert.equal(button(s,action==='verify'?'Gửi lại mã xác thực':'Xác nhận OTP').props.disabled,false);
 assert.equal(s.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery().kind,'confirmed');
});

test('G06 uncertain OTP verify preserves immutable command across rate limit and manual replay',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});const calls=[];
 const s=screen('app/(auth)/otp-verify.tsx',{params:otpParams(),api:{verifyReporterOtpReal:async(...args)=>{calls.push(args);if(calls.length===1)throw Error('transport');throw rate(calls.length===2?4:6);}}});t.after(()=>s.unmount());s.render();await s.flush();
 s.nodes().find(n=>n.props.testID==='otp-input').props.onChangeText('012345');s.render();await s.press('Xác nhận OTP');await s.flush();
 await s.press('Kiểm tra yêu cầu xác thực trước');await s.flush();assert.ok(button(s,'Thử lại sau 4 giây'));
 assert.equal(button(s,'Gửi lại mã xác thực').props.disabled,true);assert.equal(s.nodes().find(n=>n.props.testID==='otp-input').props.editable,false);
 t.mock.timers.setTime(105000);s.render();await s.flush();assert.equal(calls.length,2);await s.press('Kiểm tra yêu cầu xác thực trước');await s.flush();
 assert.deepEqual(calls[2],calls[0]);assert.ok(button(s,'Thử lại sau 6 giây'));assert.equal(s.h.getAuth().token,null);
});

test('G06 OTP errors keep invalid, expired and attempts meanings separate from rate',()=>{
 const map=harness().load('src/api/reporterOtp.ts').reporterOtpProblem;
 for(const [status,code,kind]of [[400,'registration_otp_invalid','invalid'],[410,'registration_otp_expired','expired'],[429,'registration_otp_attempts_exceeded','attempts']]){
  const result=map({response:{status,data:{code},headers:{'Retry-After':'30'}}});assert.equal(result.kind,kind);assert.equal(result.retryAt,null);
 }
});

test('G06 reset request and confirm cooldowns are independent, forms survive and no false success/logout',async t=>{
 let requests=0,confirms=0,completed=0;
 const s=screen('src/components/ReporterPasswordReset.tsx',{exportName:'ReporterPasswordReset',props:{onComplete:()=>completed++},modules:{'./Button':{Button:'Button'},'./InputField':{InputField:'InputField'},'../api/reporterPasswordReset':{
  ...harness().load('src/api/reporterPasswordReset.ts'),requestReporterReset:async()=>{requests++;if(requests>1)throw rate(9);},confirmReporterReset:async()=>{confirms++;throw rate(14);},
 }}});t.after(()=>s.unmount());s.render();await s.flush();s.input('Email người phản ánh','fixture@example.test');await s.press('Gửi mã OTP');await s.flush();
 assert.ok(button(s,'Gửi mã mới')); // No invented 60-second cooldown on success.
 s.input('Mã đặt lại mật khẩu','012345');s.input('Mật khẩu mới','synthetic-value');
 const press=button(s,'Đổi mật khẩu').props.onPress;press();press();await s.flush();assert.equal(confirms,1);assert.ok(button(s,'Xác nhận sau 14 giây'));
 assert.equal(button(s,'Gửi mã mới').props.disabled,false);await s.press('Gửi mã mới');await s.flush();assert.ok(button(s,'Gửi lại sau 9 giây'));
 assert.equal(field(s,'Email người phản ánh').props.value,'fixture@example.test');assert.equal(field(s,'Mã đặt lại mật khẩu').props.value,'012345');assert.equal(field(s,'Mật khẩu mới').props.value,'synthetic-value');
 assert.equal(requests,2);assert.equal(completed,0);assert.equal(s.h.getAuth().token,null);
});

test('G06 seven API wrappers preserve route/payload, raw failures and safe diagnostics without retries',async()=>{
 const calls=[],failure=rate(16);const h=harness();h.login();const originalToken=h.getAuth().token;h.client.post=async(...args)=>{calls.push(args);throw failure;};
 const auth=h.load('src/api/authApi.ts'),reset=h.load('src/api/reporterPasswordReset.ts');
 // The shared harness replaces Reporter APIs for unrelated screens; load the shipped module directly here.
 const reporter=h.load('src/api/reporterApi.ts');
 const actions=[['login',()=>auth.loginReal(' Fixture@Example.Test ','synthetic-value'),{email:'fixture@example.test',password:'synthetic-value'}],
  ['register',()=>reporter.registerReporterReal({email:'fixture@example.test',password:'synthetic-value',displayName:'Fixture',reporterType:'CITIZEN'},'original-key')],
  ['resend',()=>reporter.resendReporterOtpReal('intent','original-key'),{intentId:'intent'}],
  ['verify',()=>reporter.verifyReporterOtpReal('intent','012345','original-key'),{intentId:'intent',otp:'012345'}],
  ['resetRequest',()=>reset.requestReporterReset('fixture@example.test'),{email:'fixture@example.test'}],
  ['resetConfirm',()=>reset.confirmReporterReset('fixture@example.test','012345','synthetic-value'),{email:'fixture@example.test',otp:'012345',newPassword:'synthetic-value'}],
  ['recovery',()=>auth.requestPasswordRecoveryReal('fixture@example.test'),{email:'fixture@example.test'}]];
 const r=h.load('src/api/authRateLimit.ts');
 for(const [action,send,body]of actions){await assert.rejects(send(),e=>e===failure);assert.equal(calls.at(-1)[0],r.AUTH_ENDPOINTS[action]);if(body)assert.equal(JSON.stringify(calls.at(-1)[1]),JSON.stringify(body));if(['register','resend','verify'].includes(action))assert.equal(calls.at(-1)[2].headers['Idempotency-Key'],'original-key');assert.ok(r.authCooldownUntil(action,h.client.defaults.baseURL)>Date.now());}
 assert.equal(calls.length,7);assert.equal(h.getAuth().token,originalToken);assert.equal(h.getAuth().status,'AUTHENTICATED');assert.equal(r.authDiagnostics().length,7);assert.doesNotMatch(JSON.stringify(r.authDiagnostics()),/synthetic-value|012345|fixture@example/);
});
