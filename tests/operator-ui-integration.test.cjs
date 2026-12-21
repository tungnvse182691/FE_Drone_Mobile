const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

test('survey type comes from the task while scope, project and navigation remain separate', () => {
  for (const [surveyType, expected] of [
    ['PERIODIC', 'Khảo sát định kỳ'], ['AD_HOC', 'Khảo sát đột xuất / Sự cố'],
    ['BASELINE', 'Khảo sát cơ sở'], ['UNKNOWN', 'Chưa xác định loại khảo sát'],
    [null, 'Chưa xác định loại khảo sát'], [undefined, 'Chưa xác định loại khảo sát'],
    ['FUTURE_TYPE', 'Chưa xác định loại khảo sát'], ['__proto__', 'Chưa xác định loại khảo sát'],
  ]) {
    const task = { id: 'task-1', status: 'ACCEPTED', surveyType, projectName: 'Dự án thật',
      scope: [{ targetBand: 'SURFACE', segmentIds: ['segment'] }] };
    const original = JSON.stringify(task);
    const s = screen('src/components/drone/OperatorTaskRow.tsx', {
      exportName: 'OperatorTaskRow', props: { task, onPress() {} },
      modules: { '../Card': { Card: 'Card' }, '../AnimatedPressable': { AnimatedPressable: 'AnimatedPressable' } },
    });
    s.render();
    const text = s.nodes().filter(n => n.type === 'Text').map(n => n.props.children.flat(Infinity).join('')).join('\n');
    assert.ok(text.includes(expected), `${surveyType}: ${text}`);
    assert.match(text, /Dự án thật · Mặt đường · 1 phân đoạn/);
    assert.match(text, /Dự án thật/);
    assert.equal(JSON.stringify(task), original);
    s.unmount();
  }
});

test('integrated row never invents a current-task designation and preserves navigation', () => {
  for (const status of ['Accepted', 'ACCEPTED', 'InProgress', 'IN_PROGRESS', 'Submitted', 'Completed', 'NEW_ASSIGNED', 'SUPPLEMENT_REQUIRED', 'UNKNOWN']) {
    let presses = 0;
    const s = screen('src/components/drone/OperatorTaskRow.tsx', {
      exportName: 'OperatorTaskRow',
      props: { task: { id: 'task-1', status, scope: [] }, onPress: () => presses++ },
      modules: { '../Card': { Card: 'Card' }, '../AnimatedPressable': { AnimatedPressable: 'AnimatedPressable' } },
    });
    s.render();
    const markers = s.nodes().filter(n => n.props.testID === 'operator-current-task');
    assert.equal(markers.length, 0, status);
    s.nodes().find(n => n.type === 'AnimatedPressable').props.onPress();
    assert.equal(presses, 1, status);
    s.unmount();
  }
});

test('integrated row shows the assigned deadline only when the server supplies a date', () => {
  for (const [dueAt, expected] of [['2026-11-28T05:30:00Z', true], [null, false], ['invalid', false]]) {
    const s = screen('src/components/drone/OperatorTaskRow.tsx', {
      exportName: 'OperatorTaskRow',
      props: { task: { id: 'task-1', status: 'NEW_ASSIGNED', scope: [], dueAt }, onPress() {} },
      modules: { '../Card': { Card: 'Card' }, '../AnimatedPressable': { AnimatedPressable: 'AnimatedPressable' } },
    });
    s.render();
    const due = s.nodes().find(n => n.props.testID === 'operator-task-deadline');
    assert.equal(Boolean(due), expected);
    if (expected) { assert.match(due.props.children[0], /Hạn nộp/); assert.match(due.props.children[1].props.children.join(''), /28\/11\/2026/); }
    s.unmount();
  }
});
