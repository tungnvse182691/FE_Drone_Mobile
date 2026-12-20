const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, task, id } = require('./package45-drone.test.cjs');
const text = s => JSON.stringify(s.nodes().filter(n => n.type === 'Text'));
const fixture = { ...task, status: 'SUBMITTED', version: 'AAAAAAAAAAE=', scope: [{ routeVersionId: id(4), segmentSetId: id(5), segmentIds: [id(6)], targetBand: 'SURFACE' }] };

test('UI05 Home supersedes 02B duplicate shortcuts with Survey V2 summary and mission navigation', async () => {
  const routes = [];
  const s = drone('home', {}, {
    moduleFactories: { 'expo-router': ({ modules }) => ({ ...modules['expo-router'], useRouter:()=>({ push: r => routes.push(r) }) }) },
  });
  s.h.client.get=async()=>({data:{items:[{...fixture,status:'IN_PROGRESS',projectName:'Tuyến ĐH.05'}],nextCursor:null,asOf:new Date().toISOString()}});
  s.render(); await s.flush();
  assert.doesNotMatch(text(s), /Chưa xác nhận an toàn|AAAAAAAAAAE=|Đồng bộ/);
  const button = s.nodes().find(n => n.props.testID === 'open-survey-tasks');
  assert.ok(button.props.style.minHeight >= 48 && button.props.style.minWidth >= 48);
  button.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(routes.at(-1))), '/(drone)/requests');
  assert.ok(s.nodes().find(n => n.props?.testID === `survey-home-mission-${id(3)}-${id(2)}`));
  s.unmount();
});

test('02B Survey detail protects technical IDs while retaining map, back and recovery',async()=>{
  const params={projectId:fixture.projectId,surveyTaskId:fixture.id},routes=[];
  const s=drone('request-detail',{},{
    expose:'SurveyTaskDetail',exportName:'SurveyTaskDetail',props:{params},
    moduleFactories:{'expo-router':({modules})=>({...modules['expo-router'],useRouter:()=>({push:r=>routes.push(r),back:()=>routes.push('back'),canGoBack:()=>true})})},
    modules:{'../../src/api/droneSurveyResponse':{surveyResponseAvailable:true,surveyTaskCanRespond:()=>false,
      readPendingSurveyResponse:async()=>({replayEtag:'"AAAAAAAAAAE="'})}},
  });
  s.h.client.get=async()=>({data:fixture,headers:{etag:'"AAAAAAAAAAE="'}});s.render();await s.flush();
  assert.doesNotMatch(text(s),new RegExp([fixture.version,fixture.id,fixture.projectId].join('|')));
  const header=s.nodes().find(n=>n.type==='SafeAreaScreen').props.header;
  assert.equal(header.props.showBack,true);header.props.onBack();assert.equal(routes.at(-1),'back');
  s.tap('survey-open-map');assert.deepEqual(structuredClone(routes.at(-1)),{pathname:'/(drone)/survey-map',params});
  assert.ok(s.nodes().some(n=>n.props.testID==='survey-reconcile-response'));
  assert.equal(s.nodes().find(n=>n.type==='SurveyDatasetPanel').props.writable,false);
  assert.ok(!s.nodes().some(n=>n.props.testID==='survey-open-decline'));s.unmount();
});

test('02B Sync separates local recovery and server navigation without manual ID input',async()=>{
 const calls=[],identity={actorId:id(1),role:'DRONE_OPERATOR'};
 const s=drone('sync',{}, {expose:'DroneSyncContent',exportName:'DroneSyncContent',props:{identity},modules:{
   'expo-sqlite':{},'../../src/offline/database':{openDatabase:()=>({}),initDatabase:async()=>{}},
   '../../src/offline/upload-queue':{sameQueueIdentity:()=>true,createQueueReader:()=>({cancel(){},read:async()=>[]})},
   '../../src/api/droneSurveyDataset':{listSurveyRecovery:async()=>[{projectId:fixture.projectId,taskId:fixture.id,state:'UNKNOWN_OUTCOME'}]},
 }});
 s.h.client.get=s.h.client.post=url=>calls.push(url);s.render();await s.flush();
 assert.match(text(s),/Cần đối soát lần nộp dữ liệu/);assert.match(text(s),/Chuyến khảo sát/);
 assert.equal(s.nodes().filter(n=>n.type==='TextInput').length,0);s.tap('survey-sync-open-tasks');
 assert.equal(s.nav.at(-1).pathname,'/(drone)/requests');assert.deepEqual(calls,[]);s.unmount();
});
