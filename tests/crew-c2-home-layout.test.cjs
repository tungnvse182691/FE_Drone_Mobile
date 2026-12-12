// Structural regression for the account heading that overflowed on OPPO at
// 360dp/font scale 1.15. Native text measurement is verified on the device.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

test('Crew V4 Home omits the duplicate account heading and keeps task capture navigation', () => {
  const s = screen('app/(crew)/home.tsx', { modules: {
    './tasks': { useCrewInbox: () => ({ enabled: false, tasks: [], query: {} }), CrewInboxState: 'CrewInboxState', TASK_MODE_CHIP: {} },
    '../../src/api/crewApi': { crewTaskIsComplete: () => false },
    '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
    '../../src/components/Card': { Card: 'Card' },
    '../../src/components/CrewTaskStatus': { CrewTaskStatus: 'CrewTaskStatus' },
    '../../src/components/crew/CrewMotion': { CrewPressable: 'CrewPressable', CrewContentTransition: 'CrewContentTransition' },
    '../../src/components/crew/CrewHomeTaskPressable': { CrewHomeTaskPressable: 'Pressable' },
  } });
  s.render();
  const text = s.nodes().filter(n => n.type === 'Text').map(n => n.props.children.flat(Infinity).join('')).join(' ');
  assert.doesNotMatch(text, /TÀI KHOẢN HIỆN TRƯỜNG|Chưa có tên tài khoản/);
  assert.equal((text.match(/Nhiệm vụ được giao/g) || []).length, 1);
  const capture = s.nodes().find(n => n.props.accessibilityLabel === 'Chọn nhiệm vụ để chụp ảnh');
  assert.ok(capture);
  capture.props.onPress();
  assert.equal(s.nav[0], '/(crew)/tasks');
  s.unmount();
});
