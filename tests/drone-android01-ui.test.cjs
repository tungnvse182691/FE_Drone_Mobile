const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, id } = require('./package45-drone.test.cjs');
const allText = s => JSON.stringify(s.nodes().filter(n => n.type === 'Text'));

test('Operator decline summary follows validated receipt without refetching a revoked assignment', async () => {
  let reads = 0;
  const task = { id: id(2), projectId: id(3), operatorId: id(1), scope: [], status: 'NEW_ASSIGNED', version: 'v1' };
  const s = drone('request-decline', {
    getOperatorSurveyTaskDetailReal: async () => { reads++; return { data: task }; },
    getOperatorWorkPackageReal: async () => ({ data: { task } }),
  }, { params: { taskId: task.id } });
  s.render(); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'Chip').props.label, 'Mới giao');
  const panel = s.nodes().find(n => n.type === 'DroneTaskCommandPanel');
  assert.equal(typeof panel.props.onResolved, 'function');
  panel.props.onResolved('REJECTED'); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'Chip').props.label, 'Đã từ chối');
  assert.match(allText(s), /không còn cho phép từ chối mới/);
  assert.equal(reads, 1);
  s.unmount();
});

test('DRONE-ANDROID-01 Home names the mission-list shortcut honestly and keeps its destination', async () => {
  const routes = [];
  const s = drone('home', {}, {
    moduleFactories: { 'expo-router': ({ modules }) => ({ ...modules['expo-router'], useRouter:()=>({ push: route => routes.push(route) }) }) },
    modules: {
      '../../src/api/droneB6Api': {
        droneB6MissionKey: (p, m) => `${p}:${m}`,
        listDroneMissionsM15: async () => ({ items: [], nextCursor: null }),
      },
    },
  });
  s.render(); await s.flush();
  const shortcut = s.nodes().find(n => n.type === 'AnimatedPressable' && n.props.testID === 'open-b6-missions');
  assert.ok(shortcut, 'mission-list shortcut must not promise SD ingestion');
  assert.doesNotMatch(allText(s), /Nạp thẻ SD/);
  assert.doesNotMatch(allText(s), /Thời tiết:|Thiết bị:|An toàn bay|Sẵn sàng bay/);
  shortcut.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), { pathname: '/(drone)/requests', params: { mode: 'b6' } });
  s.unmount();
});

test('DRONE-ANDROID-01 advanced task lookup displays Vietnamese status without changing GET', async () => {
  const props = { scope: '' }; let calls = 0, sessionIdentity;
  const s = drone('log', {
    listOperatorSurveyTasksReal: async () => ({ items: [], nextCursor: null }),
    getOperatorSurveyTaskDetailReal: async taskId => { calls++; return { data: { id: taskId, operatorId: id(1), projectId: id(3), version: 'v1', status: 'ACCEPTED' } }; },
  }, { expose: 'DroneLogContent', exportName: 'DroneLogContent', props,
    modules: {
      '../../src/api/authApi': { passwordSessionIdentity: token => sessionIdentity(token) },
      '../../src/api/client': { apiClient: { defaults: { baseURL: null } } },
      '../../src/components/drone/DroneMotion': { DroneContentTransition: ({ children }) => children },
      '../../src/components/drone/DroneTaskCommandPanel': { DroneTaskRecoveryList: 'DroneTaskRecoveryList' },
    } });
  sessionIdentity = s.h.load('src/api/authApi.ts').passwordSessionIdentity;
  props.scope = JSON.stringify([null, s.h.load('src/api/authApi.ts').passwordSessionIdentity(s.h.getAuth().token)]);
  s.render(); await s.flush();
  s.press('Tra cứu nâng cao bằng mã máy chủ'); await s.flush();
  s.nodes().find(n => n.type === 'TextInput' && n.props.accessibilityLabel === 'Mã nhiệm vụ máy chủ').props.onChangeText(id(2));
  await s.flush(); s.press('Đọc trạng thái nhiệm vụ'); await s.flush();
  assert.equal(calls, 1); assert.match(allText(s), /Đã nhận/); assert.doesNotMatch(allText(s), /ACCEPTED|Nhật ký chuyến bay/);
  s.unmount();
});

test('DRONE-ANDROID-01 Sync describes a local queue and gives its summary separate vertical space', async () => {
  const identity = { actor: id(1), environment: 'fixture', session: 'fixture', role: 'DRONE_OPERATOR' };
  let rows = [];
  const s = drone('sync', {}, { expose: 'DroneSyncContent', exportName: 'DroneSyncContent', props: { identity }, modules: {
    'expo-sqlite': {},
    '../../src/components/drone/DroneTaskCommandPanel': { DroneTaskRecoveryList: 'DroneTaskRecoveryList' },
    '../../src/offline/database': { openDatabase: () => ({}), initDatabase: async () => {} },
    '../../src/offline/upload-queue': { currentQueueIdentity: () => identity, sameQueueIdentity: () => true, createQueueReader: () => ({ cancel() {}, read: async () => rows }), queueChecksumLabel: () => '' },
  } });
  s.render(); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'SafeAreaScreen').props.header.props.title, 'Đồng bộ clip');
  assert.doesNotMatch(allText(s), /ĐỒNG BỘ NỀN|DANH SÁCH TỆP CHỜ TẢI|Không có tệp nào/);
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'tab').length, 0);
  assert.doesNotMatch(allText(s), /0 mục ghi nhận cục bộ|BẢO TOÀN DỮ LIỆU TRÊN THIẾT BỊ/);
  assert.ok(s.nodes().some(n => n.type === 'DroneTaskRecoveryList'));
  assert.ok(s.nodes().some(n => n.type === 'DroneUploadRecoveryList'));
  const summary = s.nodes().find(n => n.type === 'Card' && JSON.stringify(n.props.children).includes('Không có mục chờ xử lý'));
  const reload = s.nodes().find(n => n.type === 'Pressable' && n.props.accessibilityLabel === 'Đọc lại hàng đợi');
  assert.ok(summary);
  assert.ok(summary.props.children.includes(reload), 'Readback is its own action inside the queue summary');
  assert.ok(reload.props.style({ pressed: false }).some(style => style?.minHeight >= 48));
  await reload.props.onPress(); await s.flush();
  assert.match(allText(s), /không gửi dữ liệu/);
  rows = [{ id: 'retained', kind: 'submit_dataset', status: 'UNKNOWN_OUTCOME', attempt: 1 }];
  await s.nodes().find(n => n.props.accessibilityLabel === 'Đọc lại hàng đợi').props.onPress(); await s.flush();
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'tab').length, 2);
  assert.match(allText(s), /Chưa rõ kết quả|BẢO TOÀN DỮ LIỆU TRÊN THIẾT BỊ/);
  s.unmount();
});
