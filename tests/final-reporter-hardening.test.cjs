const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen, deferred, harness, otpIntent, otpParams } = require('./helpers/roadfe-screen.cjs');

const registerTitle = 'Đăng ký và nhận mã xác thực';
const resumeTitle = 'Tiếp tục xác thực';
const recoverTitle = 'Kiểm tra lần đăng ký trước';
const verifyTitle = 'Xác nhận OTP';
const resendTitle = 'Gửi lại mã xác thực';
const replayTitle = 'Kiểm tra yêu cầu xác thực trước';
const problem = (status, code, data = {}) => ({ response: { status, data: { code, ...data } } });
const ui = s => JSON.stringify(s.nodes());
const otpInput = s => s.nodes().find(node => node.props?.testID === 'otp-input');
const button = (s, title) => s.nodes().find(node => node.props?.title === title);

function open(t, file, options) {
  const s = screen(file, options);
  t.after(() => s.unmount());
  s.render();
  return s;
}

function fill(s) {
  s.input('Họ và tên', 'Fixture Person');
  s.input('Email', 'fixture@example.test');
  s.input('Mật khẩu', 'synthetic-value');
}

function enter(s, code = '123456') {
  otpInput(s).props.onChangeText(code);
  s.render();
}

test('registration uncertain retry keeps exact payload/key and blocks edits', async t => {
  const calls = [];
  const s = open(t, 'app/(auth)/register.tsx', {
    api: { registerReporterReal: async (...args) => { calls.push(args); throw Error('timeout'); } },
  });
  fill(s);
  await s.press(registerTitle);
  await s.flush();
  assert.equal(button(s, registerTitle), undefined);
  assert.equal(s.nodes().find(node => node.props?.label === 'Mật khẩu'), undefined);
  await s.press(recoverTitle);
  assert.deepEqual(calls[0], calls[1]);
  await s.flush();
  assert.equal(button(s, registerTitle), undefined);
  assert.equal(calls.length, 2);
});

test('registration settles after back, prevents duplicate dispatch and resumes without a new write', async t => {
  const pending = deferred();
  let calls = 0;
  const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: () => { calls++; return pending.promise; } } });
  fill(s);
  const request = s.press(registerTitle);
  await s.press(registerTitle);
  s.blur();
  pending.resolve(otpIntent());
  await request;
  assert.equal(s.nav.length, 0);
  const next = open(t, 'app/(auth)/register.tsx', { harness: s.h });
  await next.press(resumeTitle);
  assert.equal(next.nav[0].params.intentId, 'fixture-intent');
  assert.equal(calls, 1);
});

test('registration carries expiry and cooldown independently to OTP without password', async t => {
  const intent = otpIntent({ cooldownSeconds: 123 });
  const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: async () => intent } });
  fill(s);
  await s.press(registerTitle);
  const { params } = s.nav[0];
  assert.deepEqual(Object.keys(params), ['intentId']);
  const recovery = s.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery();
  assert.equal(recovery.intent.expiresAt, intent.expiresAt);
  assert.equal(recovery.intent.resendAtMs, intent.resendAtMs);
  assert.doesNotMatch(JSON.stringify(recovery), /synthetic-value/);
});

test('resend confirmed after back resumes the newest generation without calling either endpoint again', async t => {
  const issued = otpIntent({ expirySeconds: 90 });
  const newer = otpIntent({ expirySeconds: 400, cooldownSeconds: 123 });
  const pending = deferred();
  let registers = 0, resends = 0;
  const form = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: async () => { registers++; return issued; } } });
  fill(form);
  await form.press(registerTitle);
  const otp = open(t, 'app/(auth)/otp-verify.tsx', { harness: form.h, params: form.nav[0].params,
    api: { resendReporterOtpReal: () => { resends++; return pending.promise; } } });
  await otp.flush();
  const sending = otp.press(resendTitle);
  otp.blur();
  pending.resolve(newer);
  await sending;
  assert.equal(otp.nav.length, 0);
  await form.flush();
  await form.press(resumeTitle);
  const reopened = open(t, 'app/(auth)/otp-verify.tsx', { harness: form.h, params: form.nav.at(-1).params });
  await reopened.flush();
  const resendCooldown = reopened.nodes()
    .map(node => /^Gửi lại sau (\d+) giây$/.exec(node.props?.title ?? ''))
    .find(Boolean);
  assert.ok(resendCooldown, 'reopening must show a cooldown');
  assert.ok(Number(resendCooldown[1]) > 0 && Number(resendCooldown[1]) <= 123);
  assert.equal(form.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery().intent.resendAtMs, newer.resendAtMs);
  assert.equal(form.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery().intent.expiresAt, newer.expiresAt);
  assert.deepEqual([registers, resends], [1, 1]);
});

test('replay returning an expired intent opens original-account recovery without dispatching a fresh command', async t => {
  const calls = [];
  const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: async (...args) => {
    calls.push(args);
    if (calls.length === 1) throw Error('timeout');
    return otpIntent({ expirySeconds: -10 });
  } } });
  fill(s);
  await s.press(registerTitle);
  await s.flush();
  await s.press(recoverTitle);
  await s.flush();
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(s.nav.length, 0);
  assert.equal(button(s, resumeTitle), undefined);
  assert.ok(button(s, 'Đăng ký lại'));
  assert.match(ui(s), /Email đã nhập/);
});

test('definitive first rejection opens the form while a rejection on an uncertain replay keeps the original command', async t => {
  const calls = [];
  const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: async (...args) => {
    calls.push(args);
    if (calls.length === 2) throw Error('timeout');
    throw problem(409, 'identity_email_conflict', { detail: 'private diagnostic' });
  } } });
  fill(s);
  await s.press(registerTitle);
  await s.flush();
  assert.ok(button(s, registerTitle));
  assert.doesNotMatch(ui(s), /private diagnostic/);
  fill(s);
  await s.press(registerTitle);
  await s.flush();
  await s.press(recoverTitle);
  await s.flush();
  assert.ok(button(s, recoverTitle));
  assert.notEqual(calls[0][1], calls[1][1]);
  assert.deepEqual(calls[1], calls[2]);
});

test('OTP resend uncertain retry keeps the key, updates expiry and clears the previous code', async t => {
  const calls = [];
  const newer = otpIntent({ expirySeconds: 900, cooldownSeconds: 123 });
  const s = open(t, 'app/(auth)/otp-verify.tsx', {
    api: { resendReporterOtpReal: async (...args) => {
      calls.push(args);
      if (calls.length === 1) throw Error('timeout');
      return newer;
    } },
  });
  await s.flush();
  enter(s);
  await s.press(resendTitle);
  await s.flush();
  assert.equal(button(s, verifyTitle).props.disabled, true);
  await s.press(resendTitle);
  await s.flush();
  assert.deepEqual(calls[0], calls[1]);
  assert.ok(button(s, 'Gửi lại sau 123 giây'));
  assert.equal(otpInput(s).props.value, '');
  assert.match(ui(s), /Mã còn hiệu lực/);
});

test('OTP ignores older resend receipts without issuing a fresh key', async t => {
  const calls = [];
  const s = open(t, 'app/(auth)/otp-verify.tsx', {
    api: { resendReporterOtpReal: async (...args) => {
      calls.push(args);
      return otpIntent({ expirySeconds: 300, cooldownSeconds: 90 });
    } },
  });
  await s.flush();
  await s.press(resendTitle);
  await s.flush();
  assert.match(ui(s), /không xác nhận mã mới/);
  assert.ok(button(s, resendTitle));
  await s.press(resendTitle);
  assert.deepEqual(calls[0], calls[1]);
});

for (const action of ['verify', 'resend']) {
  for (const changed of ['blur', 'login', 'generation']) {
    test('late OTP ' + action + ' is fenced after ' + changed, async t => {
      const pending = deferred();
      const params = otpParams();
      const api = action === 'verify' ? { verifyReporterOtpReal: () => pending.promise } : { resendReporterOtpReal: () => pending.promise };
      const s = open(t, 'app/(auth)/otp-verify.tsx', { params, api });
      await s.flush();
      if (action === 'verify') enter(s);
      const request = s.press(action === 'verify' ? verifyTitle : resendTitle);
      if (changed === 'blur') s.blur();
      if (changed === 'login') s.h.login('REPORTER', 'other');
      if (changed === 'generation') {
        Object.assign(params, otpParams({ expirySeconds: 800 }));
        await s.seedOtp(params);
        s.render();
        await s.flush();
      }
      pending.resolve(action === 'verify' ? { tokens: { user: { id: 'actor' }, accessToken: s.h.jwt('actor') } } :
        otpIntent({ expirySeconds: 900, cooldownSeconds: 123 }));
      await request;
      await s.flush();
      assert.equal(s.nav.length, 0);
      assert.equal(Boolean(button(s, 'Gửi lại sau 123 giây')), action === 'resend' && changed === 'blur');
      assert.equal(s.h.getAuth().user?.id, changed === 'login' ? 'other' : undefined);
    });
  }
}

for (const changed of ['blur', 'login', 'environment']) {
  test('late registration cannot change navigation after ' + changed, async t => {
    const pending = deferred();
    const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: () => pending.promise } });
    fill(s);
    const request = s.press(registerTitle);
    if (changed === 'blur') s.blur();
    else if (changed === 'login') s.h.login();
    else s.h.client.defaults.baseURL = 'alternate-fixture-env';
    pending.resolve(otpIntent({ cooldownSeconds: 123 }));
    await request;
    assert.equal(s.nav.length, 0);
    if (changed !== 'blur') assert.equal(s.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery().kind, 'idle');
  });
}

test('foreground expires OTP, permits exact pending verify replay, and recovery reads email only from live memory', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  let onAppState;
  const calls = [];
  const s = open(t, 'app/(auth)/otp-verify.tsx', {
    params: otpParams({ expirySeconds: 90, cooldownSeconds: 10 }),
    moduleFactories: { 'react-native': ({ modules }) => ({
      ...modules['react-native'],
      AppState: { addEventListener: (_, callback) => { onAppState = callback; return { remove() {} }; } },
    }) },
    api: { verifyReporterOtpReal: async (...args) => {
      calls.push(args);
      if (calls.length === 1) throw Error('timeout');
      return { tokens: { user: { id: 'actor' }, accessToken: s.h.jwt('actor') } };
    } },
  });
  await s.flush();
  assert.match(ui(s), /1:30/);
  assert.ok(button(s, 'Gửi lại sau 10 giây'));
  enter(s);
  await s.press(verifyTitle);
  await s.flush();
  enter(s, '654321');
  onAppState('background');
  t.mock.timers.setTime(190_000);
  onAppState('active');
  await s.flush();
  assert.match(ui(s), /Mã xác thực đã hết hạn/);
  assert.equal(button(s, resendTitle), undefined);
  assert.equal(otpInput(s), undefined);
  await s.press('Đăng ký lại');
  const recovery = s.nav[0];
  assert.equal(recovery.pathname, '/(auth)/register');
  assert.deepEqual({ ...recovery.params }, { otpRecovery: '1' });
  const form = open(t, 'app/(auth)/register.tsx', { harness: s.h, params: recovery.params });
  const field = label => form.nodes().find(node => node.props?.label === label);
  assert.match(ui(form), /fixture@example\.test/);
  assert.equal(field('Mật khẩu').props.value, '');
  await s.press(replayTitle);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(s.nav.at(-1), '/(reporter)/home');
  assert.equal(s.h.load('src/api/reporterRegistrationRecovery.ts').getRegistrationRecovery().kind, 'idle');
});

test('a restored route after process restart cannot recreate a confirmed OTP window', async t => {
  const s = open(t, 'app/(auth)/otp-verify.tsx', { params: otpParams(), unconfirmedOtp: true });
  await s.flush();
  assert.match(ui(s), /Nếu đã xác thực email, hãy đăng nhập/);
  assert.equal(button(s, verifyTitle), undefined);
  assert.equal(button(s, resendTitle), undefined);
  assert.ok(button(s, 'Đăng ký lại'));
});

for (const [status, code, message, canRegister] of [
  [409, 'registration_intent_consumed', /Phiên xác thực đã được sử dụng/, false],
  [410, 'registration_otp_expired', /Mã xác thực đã hết hạn/, true],
]) {
  test(`OTP verify locks new operations after ${code} even before the client deadline`, async t => {
    const s = open(t, 'app/(auth)/otp-verify.tsx', {
      api: { verifyReporterOtpReal: async () => { throw problem(status, code); } },
    });
    await s.flush();
    enter(s);
    await s.press(verifyTitle);
    await s.flush();
    assert.match(ui(s), message);
    assert.equal(Boolean(button(s, 'Đăng ký lại')), canRegister);
    for (const title of [verifyTitle, resendTitle, replayTitle]) assert.equal(button(s, title), undefined);
    assert.equal(s.nav.length, 0);
  });
}

test('429 from a fresh resend keeps current code usable and honors Retry-After', async t => {
  const s = open(t, 'app/(auth)/otp-verify.tsx', {
    api: { resendReporterOtpReal: async () => { throw {
      response: { status: 429, data: { code: 'validation_error' }, headers: { 'retry-after': '90' } },
    }; } },
  });
  await s.flush();
  enter(s);
  await s.press(resendTitle);
  await s.flush();
  assert.ok(button(s, 'Gửi lại sau 90 giây'));
  assert.equal(button(s, verifyTitle).props.disabled, false);
  assert.equal(otpInput(s).props.value, '123456');
});

test('OTP error mapping uses status and code together, and exposes only a safe correlation ID', () => {
  const { reporterOtpProblem, otpDeadlines } = harness().load('src/api/reporterOtp.ts');
  for (const [status, code, kind] of [
    [400, 'registration_otp_invalid', 'invalid'], [400, 'validation_error', 'validation'],
    [404, 'not_found', 'missing'], [409, 'registration_intent_consumed', 'consumed'],
    [410, 'registration_otp_expired', 'expired'], [429, 'registration_otp_attempts_exceeded', 'attempts'],
    [429, 'validation_error', 'rate'], [409, 'duplicate_request', 'conflict'],
    [409, 'identity_email_conflict', 'identity'], [503, 'internal_error', 'delivery'],
  ]) {
    const mapped = reporterOtpProblem(problem(status, code, { correlationId: 'qa-correlation' }));
    assert.equal(mapped.kind, kind);
    assert.match(mapped.message, /qa-correlation/);
  }
  const mismatch = reporterOtpProblem(problem(503, 'registration_otp_expired', { correlationId: 'private@example.test' }));
  assert.equal(mismatch.kind, 'unknown');
  assert.doesNotMatch(mismatch.message, /private/);
  const expiry = Date.parse('2026-12-02T10:10:00Z');
  const serverDate = 'Wed, 02 Dec 2026 10:00:00 GMT';
  assert.deepEqual(otpDeadlines(expiry, 30, 5000, 7000, serverDate), { expiresAtMs: 604000, resendAtMs: 37000 });
  assert.ok(otpDeadlines(expiry, 0, 5000, 7000, 'Wed, 02 Dec 2026 10:10:01 GMT').expiresAtMs < 7000);
});
