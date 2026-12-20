const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, id } = require('./package45-drone.test.cjs');
const allText = s => JSON.stringify(s.nodes().filter(n => n.type === 'Text'));

test('Operator decline summary follows validated receipt without refetching a revoked assignment', async () => {
  const task={...require('./package45-drone.test.cjs').task,version:'AAAAAAAAAAE='};
  const reads=[],commands=[];
  const s=drone('request-detail',{},{
    expose:'SurveyTaskDetail',exportName:'SurveyTaskDetail',props:{params:{projectId:task.projectId,surveyTaskId:task.id}},
    modules:{'../../src/api/droneSurveyResponse':{
      surveyResponseAvailable:true,readPendingSurveyResponse:async()=>null,
      surveyTaskCanRespond:(data,etag)=>data.status==='NEW_ASSIGNED'&&etag==='"AAAAAAAAAAE="',
      respondToSurveyTask:async(authority,decision)=>{
        commands.push([authority.taskId,authority.projectId,structuredClone(decision)]);
        return {data:{...task,status:'REJECTED',version:'AAAAAAAAAAI='},etag:'"AAAAAAAAAAI="'};
      },
    }},
  });
  s.h.client.get=async url=>{reads.push(url);return {data:task,headers:{etag:'"AAAAAAAAAAE="'}};};
  s.render();await s.flush();assert.match(allText(s),/Chờ tiếp nhận/);
  s.tap('survey-open-decline');await s.flush();
  s.nodes().find(n=>n.props.testID==='survey-decline-reason').props.onChangeText('  Gió mạnh  ');await s.flush();
  s.tap('survey-decline-task');await s.flush();
  assert.deepEqual(commands,[[task.id,task.projectId,{operation:'decline',reason:'Gió mạnh',etag:'"AAAAAAAAAAE="'}]]);
  assert.match(allText(s),/Đã từ chối/);
  assert.ok(!s.nodes().some(n=>['survey-accept-task','survey-open-decline'].includes(n.props.testID)));
  assert.deepEqual(reads,['/survey-tasks/'+task.id]);
  s.unmount();
});

test('DRONE-ANDROID-01 Home names the mission-list shortcut honestly and keeps its destination', async () => {
  const routes = [];
  const s = drone('home', {}, {
    moduleFactories: { 'expo-router': ({ modules }) => ({ ...modules['expo-router'], useRouter:()=>({ push: route => routes.push(route) }) }) },
  });
  s.h.client.get=async()=>({data:{items:[],nextCursor:null,asOf:new Date().toISOString()}});
  s.render(); await s.flush();
  const shortcut = s.nodes().find(n => n.type === 'AnimatedPressable' && n.props.testID === 'open-survey-tasks');
  assert.ok(shortcut, 'mission-list shortcut must not promise SD ingestion');
  assert.doesNotMatch(allText(s), /Nạp thẻ SD/);
  assert.doesNotMatch(allText(s), /Thời tiết:|Thiết bị:|An toàn bay|Sẵn sàng bay/);
  shortcut.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), '/(drone)/requests');
  s.unmount();
});

test('DRONE-ANDROID-01 Survey detail displays Vietnamese status without changing GET', async () => {
  const calls=[];
  const s=drone('request-detail',{}, {exportName:'SurveyTaskDetail',expose:'SurveyTaskDetail',props:{params:{projectId:id(3),surveyTaskId:id(2)}}});
  s.h.client.get=async url=>{calls.push(url);return {data:{...require('./package45-drone.test.cjs').task,status:'ACCEPTED'},headers:{}};};
  s.render();await s.flush();
  assert.deepEqual(calls,['/survey-tasks/'+id(2)]); assert.match(allText(s), /Đã nhận/); assert.doesNotMatch(allText(s), /ACCEPTED|Nhật ký chuyến bay/);
  s.unmount();
});

test('DRONE-ANDROID-01 Sync describes a local queue and gives its summary separate vertical space', async () => {
  const identity = { actor: id(1), environment: 'fixture', session: 'fixture', role: 'DRONE_OPERATOR' };
  let rows = [];
  const s = drone('sync', {}, { expose: 'DroneSyncContent', exportName: 'DroneSyncContent', props: { identity }, modules: {
    'expo-sqlite': {},
    '../../src/api/droneSurveyDataset': { listSurveyRecovery: async () => [] },
    '../../src/offline/database': { openDatabase: () => ({}), initDatabase: async () => {} },
    '../../src/offline/upload-queue': { currentQueueIdentity: () => identity, sameQueueIdentity: () => true, createQueueReader: () => ({ cancel() {}, read: async () => rows }), queueChecksumLabel: () => '' },
  } });
  s.render(); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'SafeAreaScreen').props.header.props.title, 'Đồng bộ clip');
  assert.doesNotMatch(allText(s), /ĐỒNG BỘ NỀN|DANH SÁCH TỆP CHỜ TẢI|Không có tệp nào/);
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'tab').length, 0);
  assert.doesNotMatch(allText(s), /0 mục ghi nhận cục bộ|BẢO TOÀN DỮ LIỆU TRÊN THIẾT BỊ/);
  assert.ok(s.nodes().some(n=>n.props.testID==='survey-sync-open-tasks'));
  assert.match(allText(s),/Hàng đợi clip/);
  const summary = s.nodes().find(n => n.type === 'Card' && JSON.stringify(n.props.children).includes('Hàng đợi trống'));
  const reload = s.nodes().find(n => n.type === 'Pressable' && n.props.accessibilityLabel === 'Đọc lại hàng đợi');
  assert.ok(summary);
  assert.ok(summary.props.children.some(child=>child.props?.children.includes(reload)), 'Readback is its own action inside the queue summary');
  assert.ok(reload.props.style({ pressed: false }).some(style => style?.height >= 48 && style.width >= 48));
  await reload.props.onPress(); await s.flush();
  assert.match(allText(s), /không gửi lên máy chủ/);
  rows = [{ id: 'retained', kind: 'submit_dataset', status: 'UNKNOWN_OUTCOME', attempt: 1 }];
  await s.nodes().find(n => n.props.accessibilityLabel === 'Đọc lại hàng đợi').props.onPress(); await s.flush();
  const history=s.nodes().find(n=>n.type==='Pressable'&&JSON.stringify(n).includes('Lịch sử đồng bộ cũ'));
  history.props.onPress();await s.flush();
  assert.equal(s.nodes().filter(n => n.props.accessibilityRole === 'tab').length, 2);
  assert.match(allText(s), /Chưa rõ kết quả|BẢO TOÀN DỮ LIỆU TRÊN THIẾT BỊ/);
  s.unmount();
});
