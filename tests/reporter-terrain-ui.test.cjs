const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');
const flatten = value => Array.isArray(value)
  ? Object.assign({}, ...value.filter(Boolean).map(flatten)) : value ?? {};

// Layout acceptance lives in Pixel screenshots. These tests protect header
// navigation and accessibility while the responsive presentation changes.
for (const [width, fontScale] of [[320, 1.3], [360, 1.15], [360, 1.3], [390, 1], [411, 1], [430, 1]]) {
  test(`Terrain header preserves back/action and scalable text at ${width}dp/${fontScale}`, () => {
    let back = 0;
    const action = { type: 'Pressable', props: { testID: 'screen-owned-action', children: [] } };
    const s = screen('src/components/ReporterHeader.tsx', {
      exportName: 'ReporterHeader',
      props: { title: 'Bổ sung thông tin phản ánh', onBack: () => back++, rightAction: action },
      moduleFactories: {
        'react-native': ({ modules }) => ({
          ...modules['react-native'], ImageBackground: 'ImageBackground',
          useWindowDimensions: () => ({ width, height: 800, fontScale, scale: 2 }),
        }),
      },
    });
    s.render();
    const button = s.nodes().find(n => n.props.testID === 'reporter-header-back');
    assert.equal(button.props.accessibilityLabel, 'Quay lại');
    assert.ok(flatten(button.props.style).minHeight >= 48);
    button.props.onPress();
    assert.equal(back, 1);
    assert.ok(s.nodes().some(n => n.props.testID === 'screen-owned-action'));
    const title = s.nodes().find(n => n.props.accessibilityRole === 'header');
    assert.equal(title.props.children[0], 'Bổ sung thông tin phản ánh');
    assert.equal(title.props.allowFontScaling, undefined);
    assert.equal(title.props.numberOfLines, undefined, 'long titles can wrap instead of losing words');
    const logo = s.nodes().find(n => n.type === 'Image');
    assert.equal(logo.props.resizeMode, 'contain');
    assert.equal(flatten(logo.props.style).backgroundColor, undefined, 'official transparent logo has no dark frame');
    assert.equal(flatten(logo.props.style).tintColor, undefined, 'official logo keeps its original colors');
    const backing = flatten(s.nodes().find(n => n.props.testID === 'reporter-logo-backing').props.style);
    const tokens = s.h.load('src/design-tokens.ts');
    assert.equal(backing.backgroundColor, tokens.warmColors.shell);
    assert.equal(backing.borderRadius, tokens.radius.lg);
    assert.equal(backing.padding, 3);
    assert.equal(backing.width, width < tokens.crewCompact.breakpoint ? tokens.crewCompact.logo : 44);
    assert.equal(backing.height, backing.width);
    s.unmount();
  });
}

test('Terrain hero leaves the page headline to Home, without duplicating the title', () => {
  const s = screen('src/components/ReporterHeader.tsx', {
    exportName: 'ReporterHeader', props: { title: 'Cổng phản ánh dân sinh', variant: 'hero' },
  });
  s.render();
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'header').length, 0);
  assert.ok(s.nodes().some(n => n.type === 'Image' && n.props.accessibilityLabel === 'Logo Bê tông Hoàng Hải'));
  s.unmount();
});

test('Reporter section label styling preserves the input value, validation and change handler', () => {
  let value;
  const s = screen('src/components/InputField.tsx', {
    exportName: 'InputField', props: {
      appearance: 'warm', label: 'Mô tả hiện trạng', labelStyle: { fontSize: 16 },
      value: 'Nứt tấm', error: 'Cần nhập đủ mô tả', onChangeText: next => { value = next; }, multiline: true,
    },
  });
  s.render();
  const input = s.nodes().find(n => n.type === 'TextInput');
  assert.equal(input.props.value, 'Nứt tấm');
  assert.equal(input.props.multiline, true);
  input.props.onChangeText('Nứt tấm bê tông');
  assert.equal(value, 'Nứt tấm bê tông');
  assert.ok(s.nodes().some(n => n.type === 'Text' && n.props.children.includes('Cần nhập đủ mô tả')));
  s.unmount();
});
