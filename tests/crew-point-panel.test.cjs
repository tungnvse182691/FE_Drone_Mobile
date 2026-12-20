const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

async function panel(t, rows, task) {
  const sent = [];
  const queue = { data: rows, isSuccess: true, refetch() {} };
  const context = { data: {}, isSuccess: true, refetch() {} };
  const ui = screen('src/components/crew/CrewOfflinePointPanel.tsx', {
    exportName: 'CrewOfflinePointPanel',
    props: { owner: {}, scope: { projectId: 'p', taskId: 't', assignmentId: 'a' }, task, onUpdated: async () => sent.push('updated') },
    modules: {
      '../Button': { Button: 'Button' }, '../Card': { Card: 'Card' },
      '@tanstack/react-query': { useQuery: ({queryKey}) => queryKey[0] === 'point-queue' ? queue : context },
      '../../api/crewOfflineJournal': { subscribeOfflineJournal: () => () => {} },
      '../../api/crewFieldRepairPointActions': { checkFieldPointSession() {}, fieldPointPending: async () => false },
      '../../api/crewOfflinePointSync': { listSignedPointBatches: async () => rows,
        sendSignedPointBatch: async (_, id, recover) => { sent.push([id, recover]); return {phase: 'RECONCILED'}; } },
      '../../api/crewOfflinePreparation': {}, '../../api/crewPointSigningContext': {},
      '../../offline/upload-queue': { sameQueueIdentity: () => true }, '../../utils/uuid': {},
    },
  });
  t.after(ui.unmount);
  ui.render();
  ui.nodes().find(n => n.type === 'Button').props.onPress();
  await ui.flush();
  return { ui, sent, buttons: ui.nodes().filter(n => n.type === 'Button').map(n => n.props.title) };
}

test('no task source allows queue inspection only, signing needs prepared context', async t => {
  assert.deepEqual((await panel(t, [])).buttons, ['Thu gọn']);
  assert.deepEqual((await panel(t, [], {version:'v'})).buttons, ['Thu gọn', 'Tải dữ liệu điểm']);
});
for (const phase of ['IN_FLIGHT', 'UNKNOWN_OUTCOME', 'PREPARED', 'RECEIVED']) {
  test(`point panel retries ${phase} and requests interrupted recovery only for IN_FLIGHT`, async t => {
    const { ui, sent, buttons } = await panel(t, [{id:'r', phase}]);
    assert.equal(buttons.length, 2);
    ui.press(phase === 'PREPARED' ? 'Gửi bản đã ký' : 'Kiểm tra và gửi lại');
    await ui.flush();
    assert.deepEqual(sent, [['r', phase === 'IN_FLIGHT'], 'updated']);
  });
}
test('terminal point remains visible without retry or new record', async t => {
  const {buttons} = await panel(t, [{id:'r', phase:'RECEIVED', terminalItems:[{state:'CONFLICT'}]}], {version:'v'});
  assert.deepEqual(buttons, ['Thu gọn · 1 chờ xử lý']);
});
