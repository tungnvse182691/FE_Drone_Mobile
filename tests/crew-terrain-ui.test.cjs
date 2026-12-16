const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');
const flatten = value => Array.isArray(value) ? Object.assign({}, ...value.filter(Boolean).map(flatten)) : value ?? {};

// Native geometry is checked on Pixel separately; these cases protect scalable
// text, action ownership and role isolation while presentation is migrated.
for (const [width, fontScale] of [[320, 1.3], [360, 1.15], [360, 1.3], [390, 1], [411, 1], [430, 1]]) {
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

test('Crew compact header and dock adapt visual sizes while keeping actions and other roles stable', () => {
  const dimensions = { width: 411, height: 891, fontScale: 1, scale: 3.5 };
  const native = ({ modules }) => ({ ...modules['react-native'], useWindowDimensions: () => dimensions });
  const header = screen('src/components/AppHeader.tsx', { exportName: 'AppHeader', props: { subtitle: 'Công việc' }, moduleFactories: { 'react-native': native } });
  header.h.changeAuth({ role: 'REPAIR_CREW' });
  const brand = () => header.nodes().find(n => n.props.accessibilityLabel === 'BÊ TÔNG HOÀNG HẢI');
  header.render(); assert.equal(flatten(brand().props.style).fontSize, 14);
  Object.assign(dimensions, { width: 360, fontScale: 1.15 }); header.render();
  assert.equal(flatten(brand().props.style).fontSize, 13);
  assert.equal(brand().props.maxFontSizeMultiplier, undefined);
  const avatar = header.nodes().find(n => n.props.accessibilityLabel === 'Trang cá nhân');
  assert.ok(flatten(avatar.props.style({ pressed: false })).minHeight >= 48);
  header.unmount();
  for (const appearance of ['crew', 'reporter', 'default']) {
    const nav = [];
    const dock = screen('src/components/BottomNav.tsx', { exportName: 'BottomNav', props: {
      appearance, tabs: [{ icon: 'home', label: 'Trang chủ', route: '/(crew)/home' }], activeRoute: '/(crew)/home', onNavigate: r => nav.push(r),
    }, moduleFactories: { 'react-native': native } });
    dock.render();
    assert.equal(dock.nodes().find(n => n.type === 'MaterialIcons').props.size, appearance === 'crew' ? 20 : 22);
    const tab = dock.nodes().find(n => n.props.accessibilityRole === 'tab');
    assert.ok(flatten(tab.props.style).minHeight >= 48);
    assert.equal(tab.props.accessibilityState.selected, true); tab.props.onPress();
    assert.deepEqual(nav, ['/(crew)/home']);
    const text = dock.nodes().find(n => n.type === 'Text'); assert.notEqual(text.props.allowFontScaling, false);
    if (appearance === 'crew') {
      assert.equal(flatten(text.props.style).fontSize, 11);
      Object.assign(dimensions, { width: 411, fontScale: 1 }); dock.render();
      assert.equal(dock.nodes().find(n => n.type === 'MaterialIcons').props.size, 22);
      assert.equal(flatten(dock.nodes().find(n => n.type === 'Text').props.style).fontSize, 12);
      Object.assign(dimensions, { width: 360, fontScale: 1.15 });
    }
    dock.unmount();
  }
});

test('Crew compact content respects full-bleed overrides and counts safe-area insets only once', () => {
  for (const scroll of [true, false]) {
    const props = { appearance: 'crew', scroll, contentContainerStyle: { padding: 0 } };
    const s = screen('src/components/SafeAreaScreen.tsx', { exportName: 'SafeAreaScreen', props,
      moduleFactories: {
        react: ({ react }) => ({ ...react, createContext: () => ({}), useContext: () => true }),
        'react-native': ({ modules }) => ({ ...modules['react-native'], useWindowDimensions: () => ({ width: 360, height: 780, fontScale: 1.15 }) }),
      }, modules: { 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 36, left: 0, right: 0, bottom: 24 }) } },
    });
    const content = () => scroll ? flatten(s.nodes().find(n => n.type === 'ScrollView').props.contentContainerStyle) : flatten(s.nodes().at(-1).props.style);
    s.render();
    assert.equal(content().padding, 0);
    assert.equal(content().paddingHorizontal, undefined);
    const outer = flatten(s.nodes()[0].props.style);
    assert.equal(outer.paddingTop, 36);
    assert.equal(outer.paddingBottom, undefined);
    props.contentContainerStyle = undefined; s.render();
    assert.equal(content().padding, 12);
    s.unmount();
  }
});

test('R4 Crew Home preserves both in-place task actions and loaded-page scope in the compact layout', () => {
  const routes = [];
  const s = screen('app/(crew)/home.tsx', { timers: {setInterval:()=>1,clearInterval:()=>{}}, modules: {
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    './tasks': { useCrewInbox: () => ({ enabled: true, tasks: [], query: {hasNextPage:true} }), TASK_MODE_CHIP: {}, CrewInboxState: 'CrewInboxState' },
    '../../src/api/crewApi': { crewTaskIsComplete: () => false },
    '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
    '../../src/components/Card': { Card: 'Card' },
    '../../src/components/CrewTaskStatus': { CrewTaskStatus: 'CrewTaskStatus' },
    '../../src/components/crew/CrewHomeTaskPressable': { CrewHomeTaskPressable: 'Pressable' },
    '../../src/components/crew/CrewMotion': { CrewPressable: 'Pressable', CrewContentTransition: 'CrewContentTransition' },
  }, moduleFactories: { 'react-native': ({ modules }) => ({ ...modules['react-native'], ImageBackground: 'ImageBackground', useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1.3, scale: 2 }) }) } });
  s.render();
  assert.ok(s.nodes().some(n => n.type === 'Text' && n.props.children.includes('Tiến độ hôm nay')));
  const header = s.nodes().find(n => n.props.header?.type === 'AppHeader').props.header;
  assert.equal(header.props.title, 'Trang chủ');
  assert.equal(header.props.subtitle, new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  const agenda = s.nodes().find(n => n.props.testID === 'crew-home-agenda');
  const art = [agenda.props.children].flat(Infinity).find(n => n.props.testID === 'crew-home-agenda-art');
  assert.equal(typeof art.props.source, 'number');
  const road = s.nodes().find(n => n.type === 'View' && n.props.testID === 'crew-home-agenda-art');
  const roadImage = [road.props.children].flat(Infinity).find(n => n.type === 'Image');
  assert.equal(roadImage.props.resizeMode, 'cover');
  assert.equal(roadImage.props.style.width, '100%');
  assert.equal(roadImage.props.style.height, '100%');
  assert.ok(!s.nodes().some(n => n.props.testID === 'crew-home-terrain-hero'));
  const actions = s.nodes().find(n => n.props.testID === 'crew-home-actions');
  assert.equal(flatten(actions.props.style).flexDirection, 'column');
  for (const label of ['Chọn nhiệm vụ để chụp ảnh', 'Nhận việc']) s.nodes().find(n => n.props.accessibilityLabel === label).props.onPress();
  assert.deepEqual(routes, []);
  assert.ok(s.nodes().some(n => n.type === 'Text' && n.props.children.includes('Thống kê trong các nhiệm vụ đã tải')));
  s.unmount();
});
