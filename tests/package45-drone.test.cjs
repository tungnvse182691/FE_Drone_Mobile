const {test}=require('node:test'); const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const mission={projectId:id(3),missionId:id(2),routeName:'Tuyến kiểm thử phiên',state:'OFFERED',version:'v1',legs:[]};
const task={id:id(2),projectId:id(3),operatorId:id(1),scope:[],status:'NEW_ASSIGNED',version:'v1'};
function drone(file,api={},extra={}) {
  const component=name=>({[name]:name});
  const s=screen(`app/(drone)/${file}.tsx`,{...extra,modules:{
    '../../src/components/drone/RecordingDateTimeField':component('RecordingDateTimeField'),
    '../../src/components/drone/UploadTransferRate':component('UploadTransferRate'),
    '../../src/components/drone/OperatorTaskRow':{OperatorTaskRow:'OperatorTaskRow',OperatorTaskSkeleton:'OperatorTaskSkeleton'},
    '../../src/components/AppHeader':component('AppHeader'), '../../src/components/Card':component('Card'),
    '../../src/components/Chip':component('Chip'),'../../src/components/EmptyState':component('EmptyState'),
    '../../src/components/AnimatedPressable':component('AnimatedPressable'), '../../src/components/Toast':component('Toast'),
    '../../src/components/map/RoadGuardMapLibre':component('RoadGuardMapLibre'),
    ...(Object.keys(api).length ? { '../../src/api/droneApi': api } : {}), ...extra.modules,
  }}); s.h.login('DRONE_OPERATOR',id(1)); return s;
}
test('Drone profile keeps cards without fabricated pilot, hardware, statistics or cleanup success',async()=>{
  const s=drone('profile');s.render();await s.flush();
  const text=JSON.stringify(s.nodes());
  assert.doesNotMatch(text,/HH-2089|128h|M350-HH-02|142 MB|Đội Khảo sát Số 1/);
  assert.doesNotMatch(text,/Mã NV: Chưa có mã nhân viên|Đội phụ trách|Thiết bị phân bổ|Chưa có dữ liệu phân bổ/);
  assert.ok(!s.nodes().some(n=>n.props?.accessibilityLabel==='Dọn dẹp cache máy')); s.unmount();
});
for (const file of ['home', 'requests']) test(`Drone ${file} discards its late page after environment switch`, async () => {
  const pending = deferred();
  let calls = 0;
  const s = drone(file);
  s.h.client.get = (url) => {
    assert.equal(url, '/me/survey-tasks');
    return ++calls === 1 ? pending.promise : new Promise(() => {});
  };
  s.render();
  assert.equal(calls, 1);
  s.h.client.defaults.baseURL = 'other-environment';
  const survey = { ...task, status: 'NEW_ASSIGNED', projectName: mission.routeName };
  pending.resolve({ data: { items: [survey], nextCursor: null, asOf: '2026-12-20T10:00:00Z' } });
  await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()), /Tuyến kiểm thử phiên/);
  s.unmount();
});

test('Survey detail discards task data after logout', async () => {
  const pending = deferred();
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail',
    props: { params: { projectId: task.projectId, surveyTaskId: task.id } },
  });
  s.h.client.get = () => pending.promise;
  s.render();
  s.h.changeAuth({ status: 'SIGNED_OUT', user: null, token: null });
  pending.resolve({ data: { ...task, projectName: mission.routeName }, headers: {} });
  await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()), /Tuyến kiểm thử phiên/);
  s.unmount();
});

for (const file of ['request-detail', 'upload', 'survey-map']) {
  test(`Drone ${file} rejects legacy and mixed deep links without B6 network calls`, async () => {
    for (const mixed of [false, true]) {
      const calls = [];
      const s = drone(file, {}, {
        params: { projectId: id(3), missionId: id(2), legId: id(4), uploadTargetId: id(5),
          ...(mixed ? { surveyTaskId: id(6) } : {}) },
        pick: () => { calls.push('picker'); },
      });
      s.h.client.get = url => { calls.push(url); };
      s.h.client.post = url => { calls.push(url); };
      s.render();
      await s.flush();
      const text = JSON.stringify(s.nodes());
      assert.match(text, /Mở danh sách|Thiếu thông tin chuyến bay/);
      assert.doesNotMatch(text, /b6-pick-video|survey-open-map/);
      assert.deepEqual(calls, []);
      s.unmount();
    }
  });
}

test('Drone Survey detail mounts with task identity and opens the R4 dataset panel and map', async () => {
  const params = { projectId: task.projectId, surveyTaskId: task.id };
  const route = drone('request-detail', {}, { params });
  route.render();
  const mounted = route.nodes()[0];
  assert.equal(mounted.type.name, 'SurveyTaskDetail');
  assert.equal(mounted.props.params.surveyTaskId, task.id);
  assert.deepEqual(Object.keys(mounted.props.params), ['projectId', 'surveyTaskId']);
  route.unmount();
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail', props: { params },
  });
  const calls = [];
  s.h.client.get = async url => {
    calls.push(url);
    return { data: { ...task, version: 'AAAAAAAAAAE=', status: 'ACCEPTED', supplementTaskId: id(8) }, headers: { etag: '"AAAAAAAAAAE="' } };
  };
  s.render();
  await s.flush();
  assert.deepEqual(calls, [`/survey-tasks/${task.id}`]);
  assert.equal(s.nodes().find(node => node.type === 'SurveyDatasetPanel').props.writable, true);
  s.tap('survey-open-supplement');
  assert.equal(s.nav.at(-1).pathname, '/(drone)/request-detail');
  assert.deepEqual(structuredClone(s.nav.at(-1).params), { projectId: task.projectId, surveyTaskId: id(8) });
  s.tap('survey-open-map');
  assert.equal(s.nav.at(-1).pathname, '/(drone)/survey-map');
  assert.equal(s.nav.at(-1).params.projectId, task.projectId);
  assert.equal(s.nav.at(-1).params.surveyTaskId, task.id);
  assert.equal('missionId' in s.nav.at(-1).params, false);
  s.unmount();
});

test('Drone Survey detail keeps the decline reconcile action after a forbidden task read', async () => {
  const params = { projectId: task.projectId, surveyTaskId: task.id };
  const etag = '"AAAAAAAAAAE="';
  const forbidden = { response: { status: 403 } };
  let replays = 0;
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail', props: { params },
    modules: { '../../src/api/droneSurveyResponse': {
      surveyResponseAvailable: true,
      surveyTaskCanRespond: () => false,
      surveyResponseHttpStatus: error => error.response?.status,
      readPendingSurveyResponse: async () => ({ replayEtag: etag }),
      respondToSurveyTask: async (authority, decision) => {
        assert.equal(authority.taskId, params.surveyTaskId);
        assert.equal(authority.projectId, params.projectId);
        assert.equal(authority.actorId, task.operatorId);
        assert.equal(decision, undefined);
        replays++;
        throw forbidden;
      },
    } },
  });
  s.h.client.get = async () => { throw forbidden; };
  s.render();
  await s.flush();
  assert.match(JSON.stringify(s.nodes()), /Nhiệm vụ không còn khả dụng/);
  s.tap('survey-reconcile-response');
  await s.flush();
  assert.equal(replays, 1);
  assert.ok(s.nodes().some(node => node.props?.testID === 'survey-reconcile-response'));
  assert.match(JSON.stringify(s.nodes()), /Chưa xác nhận được phản hồi trước đó/);
  s.unmount();
});

module.exports = { drone, id, task };

test('Drone sync local ACK is not a server receipt and raw payload/error is not rendered',()=>{
 const s=drone('sync',{}, {exportName:'describeItem',expose:'describeItem',props:{id:'local',kind:'submit_dataset',status:'ACKED',attempt:1,last_error:'private-backend-detail',payload_json:'{}',checksum_sha256:null},modules:{'expo-sqlite':{}}});
 s.render();const result=s.nodes()[0];
 // The exported formatter returns a data object, not an Android view.
 assert.match(result.statusText,/chưa xác minh/);assert.doesNotMatch(JSON.stringify(result),/private-backend-detail/);s.unmount();
});

test('Drone Sync reads Survey recovery locally and opens the exact task without dispatch', async () => {
  const identity = { actorId: task.operatorId, role: 'DRONE_OPERATOR' };
  const history = { projectId: id(3), taskId: task.id, state: 'UNKNOWN_OUTCOME' };
  const calls = [];
  let reads = 0;
  const s = drone('sync', {}, {
    exportName: 'DroneSyncContent', expose: 'DroneSyncContent', props: { identity },
    modules: {
      'expo-sqlite': {},
      '../../src/offline/database': { openDatabase: () => ({}), initDatabase: async () => {} },
      '../../src/offline/upload-queue': { sameQueueIdentity: () => true,
        createQueueReader: () => ({ read: async () => [], cancel: () => {} }) },
      '../../src/api/droneSurveyDataset': { listSurveyRecovery: async () => { reads++; return [history]; } },
    },
  });
  s.h.client.get = url => { calls.push(url); };
  s.h.client.post = url => { calls.push(url); };
  s.render();
  await s.flush();
  assert.match(JSON.stringify(s.nodes()), /Cần đối soát lần nộp dữ liệu/);
  const refresh = s.nodes().find(node => node.props?.accessibilityLabel === 'Đọc lại hàng đợi');
  const before = reads;
  await refresh.props.onPress();
  await s.flush();
  assert.ok(reads > before);
  assert.deepEqual(s.nav, []);
  s.nodes().find(node => node.props?.onPress && JSON.stringify(node).includes('Cần đối soát lần nộp dữ liệu')).props.onPress();
  assert.equal(s.nav.at(-1).pathname, '/(drone)/request-detail');
  assert.deepEqual(structuredClone(s.nav.at(-1).params), { projectId: task.projectId, surveyTaskId: task.id });
  s.tap('survey-sync-open-tasks');
  assert.equal(s.nav.at(-1).pathname, '/(drone)/requests');
  assert.equal(s.nav.at(-1).params, undefined);
  assert.deepEqual(calls, []);
  s.unmount();
});

test('Drone Survey V2 read survives refresh within the same session and drops results after actor bounce', async () => {
  for (const bounce of [false, true]) {
    const pending = deferred();
    let calls = 0;
    const s = drone('requests');
    s.h.client.get = (url) => {
      assert.equal(url, '/me/survey-tasks');
      return ++calls === 1 ? pending.promise : new Promise(() => {});
    };
    s.render();
    assert.equal(calls, 1);
    const initial = s.h.getAuth();
    if (bounce) s.h.login('DRONE_OPERATOR', id(7));
    else s.h.changeAuth({ ...initial, status: 'REFRESHING' });
    s.h.changeAuth(initial);
    pending.resolve({ data: { items: [{ ...task, status: 'NEW_ASSIGNED', projectName: mission.routeName }], nextCursor: null } });
    await s.flush();
    const text = JSON.stringify(s.nodes());
    if (bounce) assert.doesNotMatch(text, /Tuyến kiểm thử phiên/);
    else assert.match(text, /Tuyến kiểm thử phiên/);
    s.unmount();
  }
});

test('Offline Survey detail cannot submit, respond, reconcile or follow a cached supplement', async () => {
  const s = drone('request-detail', {}, {
    exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail',
    props: { params: { projectId: task.projectId, surveyTaskId: task.id } },
    modules: {
      '../../src/api/operatorOfflineCache': {
        readOperatorSnapshot: async () => ({ data: { ...task, supplementTaskId: id(8) }, cachedAt: '2026-12-20T00:00:00Z', etag: null }),
        operatorCachedNotice: () => 'Offline snapshot',
      },
      '../../src/api/droneSurveyResponse': {
        surveyResponseAvailable: true, surveyTaskCanRespond: () => true,
        readPendingSurveyResponse: async () => ({ replayEtag: '"AAAAAAAAAAE="' }),
      },
    },
  });
  s.render();
  await s.flush();
  assert.match(JSON.stringify(s.nodes()), /Offline snapshot/);
  assert.doesNotMatch(JSON.stringify(s.nodes()), /survey-accept-task|survey-open-supplement|survey-reconcile-response|SurveyDatasetPanel/);
  s.unmount();
});

test('Offline detail shows saved work without offering a mutation during loading or network failure', async t => {
  for (const saved of [false, true]) {
    const pending = deferred();
    let dispatches = 0;
    const s = drone('request-detail', {}, {
      exportName: 'SurveyTaskDetail', expose: 'SurveyTaskDetail',
      props: { params: { projectId: task.projectId, surveyTaskId: task.id } },
      modules: {
        '../../src/api/operatorOfflineCache': {
          readOperatorSnapshot: () => pending.promise,
          operatorCachedNotice: () => 'Offline',
        },
        '../../src/api/droneSurveyResponse': {
          surveyResponseAvailable: true, surveyTaskCanRespond: () => true,
          readPendingSurveyResponse: async () => ({ replayEtag: '"AAAAAAAAAAE="' }),
          respondToSurveyTask: async () => { dispatches++; },
        },
      },
    });
    t.after(() => s.unmount());
    s.render();
    await s.flush();
    const check = () => assert.doesNotMatch(JSON.stringify(s.nodes()), /survey-reconcile-response|survey-accept-task|SurveyDatasetPanel/);
    check();
    if (saved) pending.resolve({ data: task, cachedAt: '2026-12-20T00:00:00Z', etag: null,
      work: { segmentCount: 2, bands: ['SURFACE'], access: [106.6, 10.8] } });
    else pending.reject({ code: 'ERR_NETWORK' });
    await s.flush();
    check();
    if (saved) assert.match(JSON.stringify(s.nodes()), /Gói công việc.*Mặt đường.*Điểm tiếp cận.*Kết nối mạng/);
    assert.equal(dispatches, 0);
  }
});
