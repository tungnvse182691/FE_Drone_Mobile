const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen, deferred, harness, otpIntent, otpParams } = require('./helpers/roadfe-screen.cjs');

const registerTitle = 'Đăng ký và nhận mã xác thực';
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
  await s.press(registerTitle);
  assert.deepEqual(calls[0], calls[1]);
  s.input('Họ và tên', 'Other Fixture');
  await s.press(registerTitle);
  assert.equal(calls.length, 2);
});

test('registration carries expiry and cooldown independently to OTP without password', async t => {
  const intent = otpIntent({ cooldownSeconds: 123 });
  const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: async () => intent } });
  fill(s);
  await s.press(registerTitle);
  const { params } = s.nav[0];
  assert.equal(params.expiresAt, intent.expiresAt);
  assert.equal(params.expiresAtMs, String(intent.expiresAtMs));
  assert.equal(params.resendAtMs, String(intent.resendAtMs));
  assert.doesNotMatch(JSON.stringify(params), /synthetic-value/);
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
  assert.ok(button(s, 'Gửi lại mã sau 123s'));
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
        s.render();
        await s.flush();
      }
      pending.resolve(action === 'verify' ? { tokens: { user: { id: 'actor' }, accessToken: s.h.jwt('actor') } } :
        otpIntent({ expirySeconds: 900, cooldownSeconds: 123 }));
      await request;
      await s.flush();
      assert.equal(s.nav.length, 0);
      assert.equal(button(s, 'Gửi lại mã sau 123s'), undefined);
      assert.equal(s.h.getAuth().user?.id, changed === 'login' ? 'other' : undefined);
    });
  }
}

for (const changed of ['blur', 'login']) {
  test('late registration cannot change navigation after ' + changed, async t => {
    const pending = deferred();
    const s = open(t, 'app/(auth)/register.tsx', { api: { registerReporterReal: () => pending.promise } });
    fill(s);
    const request = s.press(registerTitle);
    if (changed === 'blur') s.blur();
    else s.h.login();
    pending.resolve(otpIntent({ cooldownSeconds: 123 }));
    await request;
    assert.equal(s.nav.length, 0);
  });
}

test('foreground expires OTP, permits only exact pending verify replay, and recovery carries email only', async t => {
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
  assert.ok(button(s, 'Gửi lại mã sau 10s'));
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
  assert.deepEqual({ ...recovery.params }, { otpRecovery: '1', recoveryEmail: 'fixture@example.test' });
  const form = open(t, 'app/(auth)/register.tsx', { params: recovery.params });
  const field = label => form.nodes().find(node => node.props?.label === label);
  assert.equal(field('Email').props.value, 'fixture@example.test');
  assert.equal(field('Mật khẩu').props.value, '');
  await s.press(replayTitle);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(s.nav.at(-1), '/(reporter)/home');
});

test('missing expiry fails closed and does not fabricate a lifetime', async t => {
  const s = open(t, 'app/(auth)/otp-verify.tsx', { params: { ...otpParams(), expiresAt: undefined } });
  await s.flush();
  assert.match(ui(s), /Chưa xác nhận được thời hạn mã/);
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
  assert.ok(button(s, 'Gửi lại mã sau 90s'));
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
