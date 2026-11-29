const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');
const words = s => JSON.stringify(s.nodes().map(n => n.props.children));
const action = (s, label) => s.nodes().find(n => n.props.onPress && JSON.stringify(n.props.children).includes(label));

test('Reporter account clears auth immediately without rendering guest during logout; durable drafts survive', () => {
  const s = screen('app/(reporter)/account.tsx');
  s.h.login(); s.h.rows.set('existing-draft', { payload: 'keep' }); s.render();
  action(s, 'Đăng xuất').props.onPress();
  assert.equal(s.h.getAuth().status, 'SIGNED_OUT');
  s.render();
  assert.doesNotMatch(words(s), /Khách|Đăng ký|actor/);
  assert.equal(s.nav.at(-1), '/(auth)');
  assert.equal(s.h.rows.get('existing-draft').payload, 'keep');
  s.unmount();
});

test('A genuine guest still sees login and registration on Reporter account', () => {
  const s = screen('app/(reporter)/account.tsx'); s.render();
  assert.match(words(s), /Khách/);
  assert.ok(s.nodes().some(n => n.props.title === 'Đăng nhập'));
  assert.ok(s.nodes().some(n => n.props.title === 'Đăng ký'));
  s.unmount();
});

test('Reporter layout keeps its Stack mounted, hides the dock during logout and resets only transient UI on unmount', () => {
  const s = screen('app/(reporter)/_layout.tsx', { modules: {
    'expo-router': { Stack: 'Stack', usePathname: () => '/account', useRouter: () => ({ push() {} }) },
    '../../src/components/BottomNav': { BottomNav: 'BottomNav' },
  }});
  s.render();
  assert.ok(s.nodes().some(n => n.props.testID === 'reporter-navigation-dock'));
  const transition = s.h.load('src/components/reporter/logoutTransition.ts').useReporterLogout;
  transition.getState().setLeaving(true); s.render();
  assert.ok(s.nodes().some(n => n.type === 'Stack'));
  assert.ok(s.nodes().some(n => n.props.testID === 'reporter-logout-transition'));
  assert.ok(!s.nodes().some(n => n.props.testID === 'reporter-navigation-dock'));
  s.unmount(); assert.equal(transition.getState().leaving, false);
});

test('Confirmed profile logout removes profile content immediately and preserves the persisted draft', () => {
  let confirmation;
  const s = screen('app/(reporter)/profile.tsx', { alert: (...args) => { confirmation = args[2]; }, modules: {
    '@tanstack/react-query': { useInfiniteQuery: () => ({ refetch() {} }), useQuery: () => ({ data: { displayName: 'Resident QA', email: 'private@example.test' }, refetch() {} }) },
    '../../src/api/authApi': { passwordSessionIdentity: () => 'session' },
    '../../src/api/reporterApi': { reporterReportsOptions: () => ({}), reportItemsFromPages: () => [], canShowReportPages: () => true },
    '../../src/components/Card': { Card: 'Card' }, '../../src/components/Toast': { Toast: 'Toast' },
  }});
  s.h.login(); s.h.rows.set('existing-draft', { payload: 'keep' }); s.render();
  s.press('Đăng xuất tài khoản');
  assert.equal(s.h.getAuth().status, 'AUTHENTICATED');
  confirmation.find(button => button.style === 'destructive').onPress();
  assert.equal(s.h.getAuth().status, 'SIGNED_OUT'); s.render();
  assert.doesNotMatch(words(s), /Resident QA|private@example.test|Vui lòng đăng nhập|Chưa tải hồ sơ/);
  assert.equal(s.nav.at(-1), '/(auth)');
  assert.equal(s.h.rows.get('existing-draft').payload, 'keep'); s.unmount();
});
