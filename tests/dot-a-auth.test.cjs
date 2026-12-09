const {test} = require('node:test');
const assert = require('node:assert/strict');
const {screen, harness, deferred, otpIntent} = require('./helpers/roadfe-screen.cjs');
const title = 'Đăng ký và nhận mã xác thực';
const recoveryTitle = 'Kiểm tra lần đăng ký trước';
function registration(api) {
  let nextKey = 0;
  const s = screen('app/(auth)/register.tsx', {api, modules: {
    '../../src/utils/uuid': {uuidv4: () => `synthetic-registration-${++nextKey}`},
  }});
  s.render();
  s.input('Họ và tên', 'Fixture Name'); s.input('Email', 'fixture@example.test');
  s.input('Mật khẩu', 'synthetic-value');
  return s;
}
for (const [status, code] of [[400,'validation_error'],[409,'duplicate_request'],[409,'identity_email_conflict'],
  [429,'validation_error'],[404,'not_found'],[503,'internal_error']]) {
  test(`A2 timeout then ${status}/${code} retains exact registration key and body`, async () => {
    const calls=[];
    const s=registration({registerReporterReal:async(input,key)=>{
      calls.push({input:JSON.stringify(input),key});
      if(calls.length===1) throw Error('synthetic transport timeout');
      if(calls.length===2) throw {response:{status,data:{code}}};
      return otpIntent({ intentId: 'synthetic-intent', cooldownSeconds: 10 });
    }});
    await s.flush(); await s.press(title); await s.flush();
    await s.press(recoveryTitle); await s.flush();
    const message = s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).filter(x=>typeof x==='string').join(' ');
    await s.press(recoveryTitle); await s.flush();
    assert.equal(calls.length,3);
    assert.equal(calls[2].key,calls[0].key);
    assert.equal(calls[2].input,calls[0].input);
    assert.match(message,/chưa.*xác nhận|chưa rõ/i);
    assert.equal(s.nav.length,1);
    assert.equal(s.nav[0].params.intentId,'synthetic-intent');
    assert.ok(!JSON.stringify(s.nav).includes('synthetic-value'));
    s.unmount();
  });
}
for (const [status,code] of [[400,'validation_error'],[409,'identity_email_conflict']]) {
  test(`A2 first definitive ${status}/${code} permits corrected input with new key`, async () => {
    const calls=[];
    const s=registration({registerReporterReal:async(input,key)=>{
      calls.push({input:{...input},key});
      if(calls.length===1) throw {response:{status,data:{code}}};
      return otpIntent({ intentId: 'corrected' });
    }});
    await s.flush(); await s.press(title); await s.flush();
    s.input('Email','corrected@example.test');
    s.input('Mật khẩu','synthetic-value');
    await s.press(title); await s.flush();
    assert.equal(calls.length,2); assert.notEqual(calls[1].key,calls[0].key);
    s.unmount();
  });
}
for (const [status, code, message] of [
  [400, 'validation_error', /định dạng chưa hợp lệ/],
  [409, 'identity_email_conflict', /Chưa thể hoàn tất yêu cầu với thông tin này/],
  [429, 'validation_error', /quá nhiều yêu cầu/],
  [503, 'internal_error', /Dịch vụ gửi mã xác thực/],
]) {
  test(`registration ${status} keeps its own error on the registration form`, async () => {
    const s = registration({registerReporterReal: async () => { throw {response: {status, data: {code}}}; }});
    await s.press(title);
    await s.flush();
    assert.equal(s.nav.length, 0);
    assert.match(JSON.stringify(s.nodes()), message);
    s.unmount();
  });
}

test('registration leaves password policy validation to BE and checks the 254-character email limit', async () => {
  const calls = [];
  const s = registration({registerReporterReal: async input => {
    calls.push(input);
    throw {response: {status: 400, data: {code: 'validation_error'}}};
  }});
  s.input('Họ và tên', 'A');
  s.input('Mật khẩu', 'weakxx');
  assert.notEqual(s.nodes().find(n => n.props?.title === title).props.disabled, true);
  await s.press(title);
  assert.equal(calls.length, 1);
  await s.flush();
  s.input('Mật khẩu', 'weakxx');
  assert.notEqual(s.nodes().find(n => n.props?.title === title).props.disabled, true);
  s.input('Email', `${'x'.repeat(251)}@a.vn`);
  await s.press(title); await s.flush();
  assert.equal(calls.length, 1);
  assert.match(s.nodes().find(n => n.props?.label === 'Email').props.error, /254/);
  s.unmount();
});

test('Reporter registration and resend require a valid 202 intent and verify requires a 200 token response', async () => {
  const calls = [];
  const intent = {intentId: '27f5ebcc-2cf4-4b77-8aea-724f1f950397', status: 'PENDING_VERIFICATION', resendAfterSeconds: 41, expiresAt: '2026-12-02T10:10:00.1234567+00:00'};
  let response = {status: 202, data: intent};
  const h = harness({modules: {'./client': {bareClient: {defaults:{baseURL:'fixture-env'},post: async (...args) => { calls.push(args); return response; }}}}});
  const api = h.load('src/api/reporterApi.ts');
  const input = {email: ' Fixture@Example.test ', password: 'synthetic-value', displayName: ' A ', reporterType: 'CITIZEN'};
  assert.equal((await api.registerReporterReal(input, 'registration-key')).resendAfterSeconds, 41);
  assert.deepEqual(calls[0], [
    '/auth/reporter-registrations', {...input, email: 'fixture@example.test', displayName: 'A'},
    {headers: {'Idempotency-Key': 'registration-key'}},
  ]);
  assert.equal((await api.resendReporterOtpReal(intent.intentId, 'resend-key')).intentId, intent.intentId);
  response = {status: 200, data: intent};
  await assert.rejects(api.registerReporterReal(input, 'other-key'));
  response = {status: 202, data: {...intent, intentId: 'another-intent'}};
  await assert.rejects(api.resendReporterOtpReal(intent.intentId, 'resend-key'));
  response = {status: 202, data: {...intent, resendAfterSeconds: -1}};
  await assert.rejects(api.registerReporterReal(input, 'registration-key'));
  for (const expiresAt of [undefined, '2026-02-30T10:10:00Z', '2026-12-02T10:10:00', '2026-12-02T10:10:00+07:00']) {
    response = {status: 202, data: {...intent, expiresAt}};
    await assert.rejects(api.registerReporterReal(input, 'registration-key'));
    await assert.rejects(api.resendReporterOtpReal(intent.intentId, 'resend-key'));
  }
  await assert.rejects(api.verifyReporterOtpReal(intent.intentId, '012345', 'verify-key'));
  response = {status: 200, data: {accessToken: 'fixture-access'}};
  assert.equal((await api.verifyReporterOtpReal(intent.intentId, '012345', 'verify-key')).tokens.accessToken, 'fixture-access');
  assert.deepEqual(calls.at(-1), [
    '/auth/reporter-registrations/verify', {intentId: intent.intentId, otp: '012345'},
    {headers: {'Idempotency-Key': 'verify-key'}},
  ]);
});
test('A2 double tap submits once and stale 202 cannot leak into a new anonymous scope', async()=>{
  const firstResponse=deferred(), secondResponse=deferred(), calls=[];
  const s=registration({registerReporterReal:(input,key)=>{
    calls.push({input,key});
    return calls.length === 1 ? firstResponse.promise : secondResponse.promise;
  }});
  await s.flush();
  const first=s.press(title); const second=s.press(title);
  assert.equal(calls.length,1);
  s.h.login(); firstResponse.resolve(otpIntent({intentId:'old-session'}));
  await Promise.all([first,second]); await s.flush(); assert.equal(s.nav.length,0);
  assert.ok(!s.nodes().some(n => n.props?.title === recoveryTitle));
  s.h.logout();
  s.h.client.defaults.baseURL='https://other.example.test/api/v1';
  s.input('Email','other@example.test');
  s.input('Mật khẩu','synthetic-value');
  const next = s.press(title);
  assert.equal(calls.length,2);
  assert.notEqual(calls[1].key,calls[0].key);
  assert.equal(calls[1].input.email,'other@example.test');
  secondResponse.resolve(otpIntent({intentId:'new-session'}));
  await next; await s.flush();
  assert.equal(s.nav.length,1);
  assert.equal(s.nav[0].params.intentId,'new-session');
  s.unmount();
});
