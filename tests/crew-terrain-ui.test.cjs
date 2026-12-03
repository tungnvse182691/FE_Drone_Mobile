const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');
const flatten = value => Array.isArray(value) ? Object.assign({}, ...value.filter(Boolean).map(flatten)) : value ?? {};

// Native geometry is checked on Pixel separately; these cases protect scalable
// text, action ownership and role isolation while presentation is migrated.
for (const [width, fontScale] of [[320, 1.3], [360, 1.3], [390, 1], [430, 1]]) {
  test(`Crew Terrain header retains back, notifications and profile at ${width}/${fontScale}`, () => {
    let back = 0, notifications = 0;
    const routes = [];
    const s = screen('src/components/AppHeader.tsx', {
      exportName: 'AppHeader', props: { subtitle: 'Hồ sơ hiện trường cần bổ sung', showBack: true, onBack: () => back++, onNotifications: () => notifications++ },
      modules: { 'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) } },
      moduleFactories: { 'react-native': ({ modules }) => ({ ...modules['react-native'], ImageBackground: 'ImageBackground', useWindowDimensions: () => ({ width, height: 720, fontScale, scale: 2 }) }) },
    });
    s.h.login('REPAIR_CREW', '11111111-1111-4111-8111-111111111111');
    s.h.changeAuth({ ...s.h.getAuth(), role: 'REPAIR_CREW' });
    s.render();
    for (const label of ['Quay lại', 'Thông báo', 'Trang cá nhân']) {
      const node = s.nodes().find(n => n.props.accessibilityLabel === label);
      assert.ok(node, label);
      const style = flatten(typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style);
      assert.ok(style.minHeight >= 48);
      node.props.onPress();
    }
    assert.equal(back, 1); assert.equal(notifications, 1);
    assert.deepEqual(routes, ['/(crew)/profile']);
    for (const text of s.nodes().filter(n => n.type === 'Text')) {
      assert.notEqual(text.props.allowFontScaling, false);
      assert.equal(text.props.numberOfLines, undefined);
    }
    assert.equal(s.nodes().find(n => n.type === 'Image').props.resizeMode, 'contain');
    s.unmount();
  });
}

test('Crew Home preserves both task actions and real counts outside the road hero', () => {
  const routes = [];
  const s = screen('app/(crew)/home.tsx', { modules: {
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    './tasks': { useCrewInbox: () => ({ enabled: true, tasks: [], query: {} }), TASK_MODE_CHIP: {}, CrewInboxState: 'CrewInboxState' },
    '../../src/api/crewApi': { crewTaskIsComplete: () => false },
    '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
    '../../src/components/Card': { Card: 'Card' },
    '../../src/components/CrewTaskStatus': { CrewTaskStatus: 'CrewTaskStatus' },
    '../../src/components/crew/CrewHomeTaskPressable': { CrewHomeTaskPressable: 'Pressable' },
    '../../src/components/crew/CrewMotion': { CrewPressable: 'Pressable', CrewContentTransition: 'CrewContentTransition' },
  }, moduleFactories: { 'react-native': ({ modules }) => ({ ...modules['react-native'], ImageBackground: 'ImageBackground', useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1.3, scale: 2 }) }) } });
  s.render();
  assert.ok(s.nodes().some(n => n.props.testID === 'crew-home-terrain-hero'));
  assert.equal(s.nodes().find(n => n.type === 'AppHeader').props.variant, 'crewHero');
  const actions = s.nodes().find(n => n.props.testID === 'crew-home-actions');
  assert.equal(flatten(actions.props.style).flexDirection, 'column');
  for (const label of ['Chọn nhiệm vụ để chụp ảnh', 'Nhận việc cần xác nhận']) s.nodes().find(n => n.props.accessibilityLabel === label).props.onPress();
  assert.deepEqual(routes, ['/(crew)/tasks', '/(crew)/receiving']);
  assert.ok(s.nodes().some(n => n.type === 'Text' && n.props.children.includes('Thống kê trong các nhiệm vụ đã tải')));
  s.unmount();
});
