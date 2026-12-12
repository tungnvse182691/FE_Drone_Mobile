const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
function header(role, props = {}, router = {}) {
  const s = screen('src/components/AppHeader.tsx', {
    exportName: 'AppHeader', props: { subtitle: 'Nhiệm vụ khảo sát', ...props },
    modules: { 'expo-router': { useRouter: () => router } },
  });
  s.h.login(role, '11111111-1111-4111-8111-111111111111');
  s.h.changeAuth({ ...s.h.getAuth(), role });
  s.render();
  return s;
}

test('V4 masthead and scalable page title are shared across the Mobile roles', () => {
  for (const [role, variant] of [
    ['DRONE_OPERATOR', 'operatorCompact'], ['DRONE_OPERATOR', undefined],
    ['REPAIR_CREW', 'operatorCompact'], ['REPORTER', 'operatorCompact'],
  ]) {
    const s = header(role, { variant });
    try {
      const nodes = s.nodes();
      const theme = s.h.load('src/design-tokens.ts').getRoadGuardTheme();
      const mark = nodes.find(n => n.type === 'View' && flatten(n.props.style).backgroundColor === theme.header.mark);
      assert.equal(flatten(mark.props.style).width, 34);
      assert.equal(flatten(mark.props.style).height, 34);
      const brand = nodes.find(n => n.type === 'Text' && n.props.children.includes('HOÀNG HẢI'));
      assert.equal(flatten(brand.props.style).fontFamily, 'Roboto-Medium');
      assert.equal(flatten(brand.props.style).color, theme.header.accent);
      assert.notEqual(brand.props.allowFontScaling, false);
      const subtitles = nodes.filter(n => n.type === 'Text' && n.props.accessibilityRole === 'header');
      assert.equal(subtitles.length, 1);
      assert.equal(subtitles[0].props.children[0], 'Nhiệm vụ khảo sát');
      assert.equal(flatten(subtitles[0].props.style).fontSize, theme.typography.headlineLg.fontSize);
      assert.equal(subtitles[0].props.numberOfLines, undefined);
    } finally { s.unmount(); }
  }
});

test('Operator compact header preserves avatar navigation and Back precedence with 48dp controls', () => {
  for (const mode of ['custom', 'history', 'fallback']) {
    const calls = [];
    const s = header('DRONE_OPERATOR', {
      variant: 'operatorCompact', showBack: true, fallbackRoute: '/(drone)/requests',
      ...(mode === 'custom' ? { onBack: () => calls.push('custom') } : {}),
    }, { canGoBack: () => mode === 'history', back: () => calls.push('back'), replace: route => calls.push(route), push: route => calls.push(route) });
    try {
      for (const label of ['Quay lại', 'Trang cá nhân']) {
        const button = s.nodes().find(n => n.props.accessibilityLabel === label);
        const style = flatten(button.props.style({ pressed: false }));
        assert.equal(style.width, 48); assert.equal(style.minHeight ?? style.height, 48);
        button.props.onPress();
      }
      assert.deepEqual(calls, [mode === 'custom' ? 'custom' : mode === 'history' ? 'back' : '/(drone)/requests', '/(drone)/profile']);
      assert.equal(s.nodes().some(n => n.props.accessibilityLabel === 'Thông báo'), false);
    } finally { s.unmount(); }
  }
});
