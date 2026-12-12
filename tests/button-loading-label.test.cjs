const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const designTokens = require('./helpers/design-tokens.cjs');

function renderButton(props, colorScheme) {
  const module = { exports: {} };
  const react = { createElement: (type, props, ...children) => ({ type, props, children }) };
  const code = ts.transpileModule(fs.readFileSync('src/components/Button.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: name => {
    if (name === 'react') return react;
    if (name === 'react-native') return { Pressable: 'Pressable', Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } };
    if (name === '../design-tokens') return designTokens;
    if (name === '../hooks/useRoadGuardTheme') return { useRoadGuardTheme: () => designTokens.getRoadGuardTheme(colorScheme) };
    throw Error(name);
  } });
  return module.exports.Button({ variant: 'primary', onPress() {}, ...props });
}

test('native button keeps its Vietnamese action label in idle, busy and disabled states', () => {
  for (const state of [{}, { loading: false }, { loading: true }, { disabled: true }]) {
    const button = renderButton({ title: 'Gửi kiểm tra', ...state });
    assert.equal(button.props.accessibilityLabel, 'Gửi kiểm tra');
    assert.equal(button.props.accessibilityState.busy, !!state.loading);
    assert.equal(button.props.disabled, !!state.loading || !!state.disabled);
  }
});

test('Button supports scoped label contrast while disabled styling keeps precedence', () => {
  const custom = { color: '#1A1D20' };
  for (const disabled of [false, true]) {
    const button = renderButton({ title: 'Gửi dữ liệu', textStyle: custom, disabled });
    const label = button.children[0].children.find(node => node?.type === 'Text');
    const styles = label.props.style.filter(Boolean);
    assert.ok(styles.includes(custom));
    assert.equal(styles.at(-1).color, disabled ? designTokens.colors.disabledText : custom.color);
  }
});

test('Button loading preserves title, uses a small contrasting spinner and disables press', () => {
  const source = fs.readFileSync('src/components/Button.tsx', 'utf8');
  assert.match(source, /<Text[\s\S]*>\s*\{title\}\s*<\/Text>/);
  for (const colorScheme of ['light', 'dark']) for (const appearance of ['default', 'warm']) {
    const button = renderButton({ title: 'Gửi kiểm tra', loading: true, appearance }, colorScheme);
    const spinner = button.children[0].children.find(node => node?.type === 'Spinner');
    assert.equal(spinner.props.size, 'small');
    assert.equal(spinner.props.color, designTokens.getRoadGuardTheme(colorScheme).colors.onPrimary);
  }
  assert.match(source, /disabled=\{isDisabled\}/);
  assert.match(source, /busy: loading/);
  assert.match(source, /explicitlyDisabled && styles\.disabled/);
  assert.doesNotMatch(source, /loading \? \(\s*<ActivityIndicator/);
});

test('Button keeps explicit disabled styling separate from loading state', () => {
  const source = fs.readFileSync('src/components/Button.tsx', 'utf8');
  assert.match(source, /const explicitlyDisabled = !!disabled/);
  assert.match(source, /const isDisabled = explicitlyDisabled \|\| !!loading/);
  assert.match(source, /explicitlyDisabled && styles\.disabledText/);
  const button = renderButton({ title: 'Gửi kiểm tra', loading: true });
  assert.equal(button.props.disabled, true);
  assert.equal(button.props.accessibilityState.busy, true);
});
