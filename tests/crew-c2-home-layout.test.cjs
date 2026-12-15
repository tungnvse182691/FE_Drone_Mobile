// Structural regression for the account heading that overflowed on OPPO at
// 360dp/font scale 1.15. Native text measurement is verified on the device.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

test('Crew Home keeps a single page heading and task capture action', (t) => {
  const s = screen('app/(crew)/home.tsx', { modules: {
    './tasks': { useCrewInbox: () => ({ enabled: false, tasks: [], query: {} }), TASK_MODE_CHIP: {} },
    '../../src/api/crewApi': { crewTaskIsComplete: () => false },
    '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
    '../../src/components/Card': { Card: 'Card' },
    '../../src/components/CrewTaskStatus': { CrewTaskStatus: 'CrewTaskStatus' },
    '../../src/components/crew/CrewMotion': { CrewPressable: 'CrewPressable', CrewContentTransition: 'CrewContentTransition' },
    '../../src/components/crew/CrewHomeTaskPressable': { CrewHomeTaskPressable: 'Pressable' },
  } });
  t.after(() => s.unmount());
  s.render();
  const text = s.nodes().filter(n => n.type === 'Text').map(n => n.props.children.flat(Infinity).join('')).join(' ');
  assert.doesNotMatch(text, /TÀI KHOẢN HIỆN TRƯỜNG/);
  const header = s.nodes().find(n => n.type === 'SafeAreaScreen').props.header;
  assert.equal(header.type, 'AppHeader');
  assert.equal(header.props.title, 'Trang chủ');
  assert.match(header.props.subtitle, /\d+\/\d+/);
  assert.doesNotMatch(text, /Chưa có tên tài khoản|Trang chủ/);
  assert.ok(s.nodes().some(n => n.props.accessibilityLabel === 'Chọn nhiệm vụ để chụp ảnh'));
});
