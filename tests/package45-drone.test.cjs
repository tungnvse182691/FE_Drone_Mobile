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
    '../../src/api/droneApi':api,...extra.modules,
    ...(extra.modules?.['../../src/api/droneB6Api'] ? { '../../src/api/droneB6Api': {
      droneB6MissionKey: (projectId, missionId) => `${projectId}:${missionId}`,
      ...extra.modules['../../src/api/droneB6Api'],
    } } : {}),
  }}); s.h.login('DRONE_OPERATOR',id(1)); return s;
}
test('Drone profile keeps cards without fabricated pilot, hardware, statistics or cleanup success',async()=>{
  const s=drone('profile');s.render();await s.flush();
  const text=JSON.stringify(s.nodes());
  assert.doesNotMatch(text,/HH-2089|128h|M350-HH-02|142 MB|Đội Khảo sát Số 1/);
  assert.doesNotMatch(text,/Mã NV: Chưa có mã nhân viên|Đội phụ trách|Thiết bị phân bổ|Chưa có dữ liệu phân bổ/);
  assert.ok(!s.nodes().some(n=>n.props?.accessibilityLabel==='Dọn dẹp cache máy')); s.unmount();
});
for (const file of ['home', 'requests']) test(`Drone ${file} discards late M15 page after environment switch`, async () => {
  const pending = deferred();
  let calls = 0;
  const s = drone(file, {}, { modules: {
    '../../src/api/droneB6Api': { listDroneMissionsM15: () => ++calls === 1 ? pending.promise : new Promise(() => {}) },
  } });
  s.render();
  s.h.client.defaults.baseURL = 'other-environment';
  pending.resolve({ items: [mission], nextCursor: null });
  await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()), /Tuyến kiểm thử phiên/);
  s.unmount();
});

test('Drone upload discards B6 picker response after logout', async () => {
  const selected = deferred();
  const s = drone('upload', {}, {
    params: { projectId: id(3), missionId: id(2), legId: id(4), etag: '"v1"', uploadTargetId: id(5), geometryVersion: 'g1' },
    pick: () => selected.promise,
  });
  s.render();
  await s.flush();
  const pending = s.tap('b6-pick-video');
  s.h.changeAuth({ status: 'SIGNED_OUT', user: null, token: null });
  selected.resolve({ canceled: false, assets: [{ name: 'private-video.mp4', uri: 'private', size: 200 }] });
  await pending;
  await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()), /private-video|Khớp trạm RTK/);
  s.unmount();
});

test('Drone detail discards M16 after logout', async () => {
  const pending = deferred();
  const s = drone('request-detail', {}, {
    params: { projectId: id(3), missionId: id(2) },
    modules: { '../../src/api/droneB6Api': { getDroneMissionDetailM16: () => pending.promise } },
  });
  s.render();
  s.h.changeAuth({ status: 'SIGNED_OUT', user: null, token: null });
  pending.resolve({ data: mission, etag: '"v1"' });
  await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()), /Tuyến kiểm thử phiên/);
  s.unmount();
});

module.exports = { drone, id, task };

test('Drone sync local ACK is not a server receipt and raw payload/error is not rendered',()=>{
 const s=drone('sync',{}, {exportName:'describeItem',expose:'describeItem',props:{id:'local',kind:'submit_dataset',status:'ACKED',attempt:1,last_error:'private-backend-detail',payload_json:'{}',checksum_sha256:null},modules:{'expo-sqlite':{}}});
 s.render();const result=s.nodes()[0];
 // The exported formatter returns a data object, not an Android view.
 assert.match(result.statusText,/chưa xác minh/);assert.doesNotMatch(JSON.stringify(result),/private-backend-detail/);s.unmount();
});

test('Drone M15 read survives refresh within the same session and drops results after actor bounce', async () => {
  for (const bounce of [false, true]) {
    const pending = deferred();
    let calls = 0;
    const s = drone('requests', {}, { modules: {
      '../../src/api/droneB6Api': { listDroneMissionsM15: () => ++calls === 1 ? pending.promise : new Promise(() => {}) },
    } });
    s.render();
    const initial = s.h.getAuth();
    if (bounce) s.h.login('DRONE_OPERATOR', id(7));
    else s.h.changeAuth({ ...initial, status: 'REFRESHING' });
    s.h.changeAuth(initial);
    pending.resolve({ items: [mission], nextCursor: null });
    await s.flush();
    const text = JSON.stringify(s.nodes());
    if (bounce) assert.doesNotMatch(text, /Tuyến kiểm thử phiên/);
    else assert.match(text, /Tuyến kiểm thử phiên/);
    s.unmount();
  }
});
