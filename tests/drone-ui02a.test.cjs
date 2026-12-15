const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, id, task } = require('./package45-drone.test.cjs');
const { screen } = require('./helpers/roadfe-screen.cjs');
const text = s => JSON.stringify(s.nodes().filter(n => n.type === 'Text' || n.type === 'Chip' || n.type === 'EmptyState' || n.type === 'OperatorTaskRow'));
const fixture = status => ({ ...task, status, version: 'AAAAAAAAAAE=', scope: [{ routeVersionId: id(4), segmentSetId: id(5), segmentIds: [id(6)], targetBand: 'SURFACE' }] });
const apiFor = t => ({ getOperatorSurveyTaskDetailReal: async () => ({ data: t, etag: `"${t.version}"` }), getOperatorWorkPackageReal: async () => ({ data: { task: t, geometryRefs: [] } }) });
const routeSpy = routes => ({ 'expo-router': ({ modules }) => ({ ...modules['expo-router'], useRouter:()=>({ push: route => routes.push(route) }) }) });

test('Legacy Requests selector queries server and retains all filter choices including empty results', async () => {
  const states = ['NEW_ASSIGNED', 'Reassigned', 'ACCEPTED', 'InProgress', 'SUBMITTED', 'Submitted', 'SUPPLEMENT_REQUIRED', 'SupplementRequired', 'COMPLETED', 'UnknownFuture'];
  const items = states.map((status, i) => ({ ...fixture(status), id: id(20 + i) }));
  const groups={WAITING:[0,1],IN_PROGRESS:[2,3],SUBMITTED:[4,5],SUPPLEMENT_REQUIRED:[6,7],COMPLETED:[8],OTHER:[9]};
  const s = drone('requests', { listOperatorSurveyTasksReal: async (cursor,_limit,q={}) => q.statusGroup ? {items:groups[q.statusGroup].map(i=>items[i]),nextCursor:null} : cursor ? { items: items.slice(5), nextCursor: null } : { items: items.slice(0, 5), nextCursor: 'next' } }, { params: { mode: 'legacy' } });
  s.render(); await s.flush();
  const tap = async label => {
    const button = s.nodes().find(n => ['Pressable', 'AnimatedPressable'].includes(n.type) && n.props.accessibilityLabel === label);
    assert.ok(button, label); button.props.onPress(); await s.flush();
  };
  assert.equal(s.nodes().filter(n => n.type === 'OperatorTaskRow').length, 5, 'default shows every task');
  assert.ok(!s.nodes().some(n => n.props.accessibilityRole === 'radio'), 'options start collapsed');
  await tap('Lọc trạng thái: Tất cả trạng thái');
  assert.ok(s.nodes().some(n => n.props.accessibilityLabel === 'Cần bổ sung'));
  await tap('Đã nộp');
  assert.equal(s.nodes().filter(n => n.type === 'OperatorTaskRow').length, 2);
  assert.ok(!s.nodes().some(n => n.props.accessibilityRole === 'radio'), 'selection closes options');
  for (const [label, indexes] of [['Chờ nhận', [0,1]], ['Đang thực hiện',[2,3]], ['Đã nộp',[4,5]], ['Cần bổ sung',[6,7]], ['Hoàn tất',[8]], ['Trạng thái khác',[9]], ['Tất cả trạng thái',[0,1,2,3,4]]]) {
    const toggle = s.nodes().find(n => n.props.accessibilityLabel?.startsWith('Lọc trạng thái:'));
    toggle.props.onPress(); await s.flush();
    await tap(label);
    assert.equal(s.nodes().filter(n => n.type === 'OperatorTaskRow').length, indexes.length);
    for (const i of indexes) assert.match(text(s), new RegExp(items[i].id.slice(0, 8)));
  }
  assert.match(text(s), /đã tải/); s.unmount();
});

test('Legacy Requests card uses one server status and no overlapping current-task badge or inert new-task tab', async () => {
  const routes = [];
  const s = drone('requests', { listOperatorSurveyTasksReal: async () => ({ items: [fixture('ACCEPTED')], nextCursor: null }) }, { params: { mode: 'legacy' }, moduleFactories: routeSpy(routes) });
  s.render(); await s.flush();
  assert.equal(s.nodes().filter(n => n.type === 'OperatorTaskRow' && n.props.task.status === 'ACCEPTED').length, 1);
  assert.doesNotMatch(text(s), /ĐANG THỰC HIỆN|Yêu cầu mới/);
  assert.ok(!s.nodes().some(n => n.type === 'Text' && n.props.children.includes('Đã nhận')), 'no duplicated footer status');
  const card = s.nodes().find(n => n.type === 'OperatorTaskRow');
  assert.ok(card); card.props.onPress();
  assert.equal(routes.at(-1).pathname, '/(drone)/request-detail');
  assert.equal(routes.at(-1).params.taskId, task.id);
  s.unmount();
});

test('Legacy Requests refresh retains selected server filter when result becomes empty', async () => {
  let current = [fixture('SUBMITTED')];
  const s = drone('requests', { listOperatorSurveyTasksReal: async (_c,_l,q={}) => ({ items: q.statusGroup ? current.filter(t=>t.status===q.statusGroup) : current, nextCursor: null }) }, { params: { mode: 'legacy' } });
  s.render(); await s.flush();
  const tap = async label => { s.nodes().find(n => n.props.accessibilityLabel === label).props.onPress(); await s.flush(); };
  await tap('Lọc trạng thái: Tất cả trạng thái'); await tap('Đã nộp');
  current = [fixture('SUPPLEMENT_REQUIRED')]; await tap('Làm mới nhiệm vụ');
  assert.equal(s.nodes().filter(n => n.type === 'OperatorTaskRow').length, 0);
  assert.ok(s.nodes().some(n => n.props.accessibilityLabel === 'Lọc trạng thái: Đã nộp'));s.unmount();
});

for (const status of ['SUBMITTED', 'SUPPLEMENT_REQUIRED', 'COMPLETED', 'ACCEPTED', 'UNKNOWN']) test(`UI02A Detail ${status} has read-only path without decline invitation`, async () => {
  const t = fixture(status), routes = [];
  const s = drone('request-detail', apiFor(t), { params: { taskId: t.id }, moduleFactories: routeSpy(routes) });
  s.render(); await s.flush();
  assert.ok(!s.nodes().some(n => n.props.accessibilityLabel === 'Từ chối nhiệm vụ'));
  s.press('Bản đồ và gói công việc'); await s.flush();
  assert.match(routes.at(-1), /work-package/); assert.ok(!routes.some(r => /request-decline/.test(r)));
  assert.ok(s.nodes().some(n => n.type === 'DroneTaskCommandPanel'), 'existing journal recovery remains reachable');
  s.unmount();
});

for (const status of ['NEW_ASSIGNED', 'REASSIGNED']) test(`UI02A Detail ${status} can navigate to decline but stale session cannot`, async () => {
  const t = fixture(status), routes = [];
  const s = drone('request-detail', apiFor(t), { params: { taskId: t.id }, moduleFactories: routeSpy(routes) });
  s.render(); await s.flush(); const cta = s.nodes().find(n => n.props.accessibilityLabel === 'Từ chối nhiệm vụ');
  assert.ok(cta); cta.props.onPress(); assert.match(routes.at(-1), /request-decline/);
  s.h.login('DRONE_OPERATOR', id(7)); cta.props.onPress(); assert.equal(routes.length, 1); s.unmount();
});

test('UI02A Detail hides decline if current source has wrong actor or mismatched ETag', async () => {
  for (const wrongActor of [false, true]) {
    const t = { ...fixture('NEW_ASSIGNED'), ...(wrongActor ? { operatorId: id(7) } : {}) };
    const api = apiFor(t); if (!wrongActor) api.getOperatorSurveyTaskDetailReal = async () => ({ data: t, etag: '"other"' });
    const s = drone('request-detail', api, { params: { taskId: t.id } }); s.render(); await s.flush();
    assert.ok(!s.nodes().some(n => n.props.accessibilityLabel === 'Từ chối nhiệm vụ')); s.unmount();
  }
});

test('UI02A direct Decline route for Submitted explains blocked preparation while retaining independent journal panel', async () => {
  const t = fixture('SUBMITTED'); const s = drone('request-decline', apiFor(t), { params: { taskId: t.id } });
  s.render(); await s.flush(); assert.match(text(s), /không còn cho phép từ chối mới/);
  assert.ok(s.nodes().some(n => n.type === 'DroneTaskCommandPanel' && n.props.operation === 'decline'));
  s.unmount();
});

test('UI02A independent decline panel blocks Submitted even if its disabled handler is called', async () => {
  let prepared = 0; const focusChanges = [];
  const s = screen('src/components/drone/DroneTaskCommandPanel.tsx', {
    exportName: 'DroneTaskCommandPanel', props: { taskId: id(2), operation: 'decline', onReasonFocusChange: focused => focusChanges.push(focused) },
    modules: {
      '../../api/droneTaskJournal': { openDroneTaskJournal: async () => ({ close() {}, read: async () => null,
        readCurrent: async () => fixture('SUBMITTED'), prepare: async () => { prepared++; } }) },
      '../../hooks/useOperatorReadScope': { useOperatorReadScope: () => ({ key: 'scope', capture: () => () => true }) },
      '../Button': { Button: 'Button' }, '../Card': { Card: 'Card' },
    },
  });
  s.render(); await s.flush();
  const input = s.nodes().find(n => n.type === 'TextInput');
  input.props.onFocus(); input.props.onBlur();
  assert.deepEqual(focusChanges,[true,false]); assert.equal(prepared,0);
  s.nodes().find(n => n.type === 'TextInput').props.onChangeText('Lý do QA'); await s.flush();
  const button = s.nodes().find(n => n.type === 'Button' && n.props.title === 'Lưu yêu cầu từ chối để xác nhận');
  assert.equal(button.props.disabled, true); await button.props.onPress(); await s.flush();
  assert.equal(prepared, 0); s.unmount();
});

test('UI02A bounded band labels never mutate wire values and unknown has neutral label', async () => {
  const s = drone('home'); const view = s.h.load('src/api/operator-task-view.ts');
  for (const [value, label] of [['SURFACE','Mặt đường'],['LEFT_EDGE','Mép trái'],['RIGHT_EDGE','Mép phải'],['FUTURE','Chưa xác định'],['toString','Chưa xác định'],['__proto__','Chưa xác định']]) {
    const t = fixture('SUBMITTED'); t.scope[0].targetBand = value;
    assert.equal(view.operatorTaskTargetBand(t), label); assert.equal(t.scope[0].targetBand, value);
  } s.unmount();
});

test('UI02A Home uses neutral mission heading and no Base64 version on card', async () => {
  const s = drone('home', {}, {
    modules: {
      '../../src/api/droneB6Api': {
        droneB6MissionKey: (p, m) => `${p}:${m}`,
        listDroneMissionsM15: async () => ({
          items: [{ missionId: id(2), projectId: id(3), routeId: id(4), routeName: 'Tuyến ĐH.05', legs: [{ legId: id(5), fromM: 0, toM: 100, stripId: 'A' }], state: 'IN_PROGRESS', version: 'AAAAAAAAAAE=' }],
          nextCursor: null,
        }),
      },
    },
  });
  s.render(); await s.flush();
  assert.match(text(s), /Chuyến bay khảo sát/);
  assert.match(text(s), /Tuyến ĐH\.05/);
  assert.doesNotMatch(JSON.stringify(s.nodes().filter(n => n.type === 'Text')), /Việc cần làm|AAAAAAAAAAE=/);
  s.unmount();
});

test('UI02A Work Package shows video-only guidance; Profile labels local queue', async () => {
  const t = fixture('SUBMITTED'); const s = drone('work-package', apiFor(t), { params: { taskId: t.id } });
  s.render(); await s.flush(); assert.doesNotMatch(text(s), /DSM|OpenDroneMap|orthomosaic|SfM/);
  assert.match(text(s), /Video 4K RGB/); assert.doesNotMatch(text(s), /SRT|GPS|dữ liệu hành trình/); assert.match(text(s), /Mặt đường/); s.unmount();
  const p = drone('profile'); p.render(); await p.flush(); assert.match(text(p), /Hàng đợi trên thiết bị/); assert.doesNotMatch(text(p), /Cài đặt đồng bộ ngoại tuyến/); p.unmount();
});
