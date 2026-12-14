const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, task } = require('./package45-drone.test.cjs');

test('Log tabs isolate visible sections without new reads or losing lookup input', async () => {
  let reads = 0;
  const s = drone('log', { listOperatorSurveyTasksReal: async () => {
    reads++; return { items: [task], nextCursor: 'next-page' };
  } }, {
    expose: ['DroneLogContent'], exportName: 'DroneLogContent', props: { scope: 'test' },
    modules: {
      '../../src/components/drone/DroneMotion': { DroneContentTransition: ({ children }) => children },
      '../../src/components/drone/DroneTaskCommandPanel': { DroneTaskRecoveryList: 'DroneTaskRecoveryList' },
    },
  });
  s.render(); await s.flush();
  const screen = s.nodes().find(n => n.type === 'SafeAreaScreen');
  assert.equal(screen.props.appearance, 'operator');
  const header = screen.props.header;
  assert.equal(header.type, 'AppHeader');
  assert.equal(header.props.showBack, true);
  assert.equal(header.props.fallbackRoute, '/(drone)/requests');
  const panel = id => s.nodes().find(n => n.props.testID === `log-panel-${id}`);
  const selected = () => s.nodes().filter(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityState.selected);
  const switchTo = async id => { s.tap(`log-tab-${id}`); await s.flush(); };
  assert.equal(selected().length, 1);
  assert.equal(selected()[0].props.testID, 'log-tab-commands');
  assert.equal(panel('commands').props.accessibilityElementsHidden, false);
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'tab').length, 2);
  assert.ok(!s.nodes().some(n => n.props.testID === 'log-tab-tasks'));
  assert.equal(panel('lookup').props.importantForAccessibility, 'no-hide-descendants');
  await switchTo('lookup');
  s.press('Tra cứu nâng cao bằng mã máy chủ'); await s.flush();
  s.nodes().find(n => n.props.accessibilityLabel === 'Mã nhiệm vụ máy chủ').props.onChangeText(task.id);
  await s.flush();
  await switchTo('commands');
  assert.equal(panel('lookup').props.accessibilityElementsHidden, true);
  assert.ok(s.nodes().some(n => n.type === 'DroneTaskRecoveryList'));
  assert.ok(s.nodes().some(n => n.type === 'DroneDatasetReadbackPanel'));
  await switchTo('commands'); await switchTo('lookup');
  assert.equal(s.nodes().find(n => n.props.accessibilityLabel === 'Mã nhiệm vụ máy chủ').props.value, task.id);
  assert.equal(reads, 0, 'Log must not fetch the survey list already available in Requests');
  assert.equal(selected().length, 1);
  s.unmount();
});

test('Log reveals the last lookup field and action after keyboard resize only while focused', async () => {
  const listeners = new Map(); let removed = 0, scrolls = 0;
  const s = drone('log', {}, {
    expose: ['DroneLogContent'], exportName: 'DroneLogContent', props: { scope: 'test' },
    modules: {
      '../../src/components/drone/DroneMotion': { DroneContentTransition: ({ children }) => children },
      '../../src/components/drone/DroneTaskCommandPanel': { DroneTaskRecoveryList: 'DroneTaskRecoveryList' },
    },
    moduleFactories: { 'react-native': ({ modules }) => ({ ...modules['react-native'], Keyboard: {
      addListener(name, fn) { listeners.set(name, fn); return { remove() { removed++; } }; },
    } }) },
  });
  s.render(); await s.flush();
  s.tap('log-tab-lookup'); await s.flush();
  s.press('Tra cứu nâng cao bằng mã máy chủ'); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'KeyboardAvoidingView').props.behavior, 'height');
  const scroll = s.nodes().find(n => n.props.testID === 'log-panel-lookup');
  scroll.props.ref.current = { scrollToEnd() { scrolls++; } };
  const panel = s.nodes().find(n => n.type === 'DroneDatasetReadbackPanel');
  listeners.get('keyboardDidShow')(); assert.equal(scrolls, 0);
  panel.props.onInputFocusChange(true);
  const beforeResize = scrolls;
  listeners.get('keyboardDidShow')(); scroll.props.onLayout();
  assert.equal(scrolls, beforeResize + 2);
  panel.props.onInputFocusChange(false);
  listeners.get('keyboardDidShow')(); scroll.props.onLayout();
  assert.equal(scrolls, beforeResize + 2);
  s.unmount(); assert.equal(removed, 1);
});
