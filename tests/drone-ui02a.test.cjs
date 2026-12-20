const { test } = require('node:test');
const assert = require('node:assert/strict');
const { drone, id, task } = require('./package45-drone.test.cjs');
const { screen } = require('./helpers/roadfe-screen.cjs');
const text = s => JSON.stringify(s.nodes().filter(n => n.type === 'Text' || n.type === 'Chip' || n.type === 'EmptyState' || n.type === 'OperatorTaskRow'));
const fixture = status => ({ ...task, status, version: 'AAAAAAAAAAE=', scope: [{ routeVersionId: id(4), segmentSetId: id(5), segmentIds: [id(6)], targetBand: 'SURFACE' }] });
const find=(s,key)=>s.nodes().find(n=>n.props.testID===key);
const cards=s=>s.nodes().filter(n=>n.props.testID?.startsWith('survey-task-'));
async function filter(s,label){
  s.tap('b6-survey-filter');await s.flush();
  const choices=s.nodes().filter(n=>n.props.accessibilityRole==='radio');
  assert.equal(choices.length,5);
  choices.find(n=>JSON.stringify(n.props.children).includes('"'+label+'"')).props.onPress();
  await s.flush();
  assert.ok(!find(s,'b6-survey-filter-sheet'));
}
function list(read){
  const s=drone('requests');
  s.h.client.get=async(url,{params})=>{
    assert.equal(url,'/me/survey-tasks');
    return {data:{items:read(params),nextCursor:null}};
  };
  return s;
}
test('Survey filters preserve every group including empty overdue and use WAITING on server',async()=>{
  const items=['NEW_ASSIGNED','REASSIGNED','ACCEPTED','IN_PROGRESS','SUBMITTED','SUPPLEMENT_REQUIRED','COMPLETED','FUTURE']
    .map((status,i)=>({...fixture(status),id:id(i+10)}));
  const queries=[];
  const s=list(q=>{queries.push(q.statusGroup);return q.statusGroup==='WAITING'?items.slice(0,2):items;});
  s.render();await s.flush();
  assert.equal(cards(s).length,5);assert.ok(!find(s,'b6-survey-filter-sheet'));
  for(const [label,indexes] of [['Chờ tiếp nhận',[0,1]],['Đã nộp',[4]],['Khác',[6,7]],['Quá hạn',[]],['Đang mở',[0,1,2,3,5]]]){
    await filter(s,label);
    assert.deepEqual(cards(s).map(n=>n.props.testID.slice(-36)).sort(),indexes.map(i=>items[i].id));
  }
  assert.deepEqual(queries,[undefined,'WAITING',undefined]);s.unmount();
});

test('Survey card has one server status and exact project and task route',async()=>{
  const s=list(()=>[fixture('ACCEPTED')]);s.render();await s.flush();
  assert.equal(cards(s).length,1);
  assert.equal(s.nodes().filter(n=>n.type==='Text'&&n.props.children.includes('Đã nhận')).length,1);
  assert.doesNotMatch(text(s),/ĐANG THỰC HIỆN|Yêu cầu mới/);
  cards(s)[0].props.onPress();
  assert.deepEqual(structuredClone(s.nav.at(-1)),{pathname:'/(drone)/request-detail',params:{projectId:task.projectId,surveyTaskId:task.id}});
  s.unmount();
});

test('Survey refresh retains WAITING when result becomes empty',async()=>{
  const queries=[];
  const s=list(q=>{queries.push(q.statusGroup);return queries.length===3?[]:[fixture('NEW_ASSIGNED')];});
  s.render();await s.flush();await filter(s,'Chờ tiếp nhận');assert.equal(cards(s).length,1);
  s.tap('b6-missions-refresh');await s.flush();
  assert.deepEqual(queries,[undefined,'WAITING','WAITING']);assert.equal(cards(s).length,0);
  assert.match(text(s),/Chờ tiếp nhận · 0/);s.unmount();
});

function detail(data,{etag='"AAAAAAAAAAE="',pending=null,dispatch=()=>assert.fail('unexpected dispatch')}={}){
  const s=drone('request-detail',{},{
    expose:'SurveyTaskDetail',exportName:'SurveyTaskDetail',props:{params:{projectId:task.projectId,surveyTaskId:task.id}},
    modules:{'../../src/api/droneSurveyResponse':{
      surveyResponseAvailable:true,readPendingSurveyResponse:async()=>pending,
      surveyTaskCanRespond:(...args)=>s.h.load('src/api/droneSurveyResponse.ts').surveyTaskCanRespond(...args),
      respondToSurveyTask:dispatch,
    }},
  });
  s.h.client.get=async()=>({data,headers:{etag}});s.render();return s;
}
for(const status of ['SUBMITTED','SUPPLEMENT_REQUIRED','COMPLETED','ACCEPTED','UNKNOWN'])test('UI02A '+status+' keeps map and dataset without decline',async()=>{
  const s=detail(fixture(status));await s.flush();
  assert.ok(!find(s,'survey-open-decline'));
  assert.equal(s.nodes().find(n=>n.type==='SurveyDatasetPanel').props.writable,status==='ACCEPTED');
  s.tap('survey-open-map');
  assert.deepEqual(structuredClone(s.nav.at(-1)),{pathname:'/(drone)/survey-map',params:{projectId:task.projectId,surveyTaskId:task.id}});
  s.unmount();
});
for(const status of ['NEW_ASSIGNED','REASSIGNED'])test('UI02A '+status+' opens decline and blocks stale submission',async()=>{
  let calls=0;const s=detail(fixture(status),{dispatch:async()=>{calls++;}});await s.flush();
  s.tap('survey-open-decline');await s.flush();
  assert.ok(find(s,'survey-decline-task').props.disabled);
  find(s,'survey-decline-reason').props.onChangeText('Gió mạnh');await s.flush();
  const submit=find(s,'survey-decline-task');assert.equal(submit.props.disabled,false);
  s.h.login('DRONE_OPERATOR',id(7));submit.props.onPress();s.render();await s.flush();
  assert.equal(calls,0);assert.ok(!find(s,'survey-decline-sheet'));s.unmount();
});
test('UI02A hides decline with wrong actor or mismatched ETag',async()=>{
  for(const wrong of [true,false]){
    const s=detail({...fixture('NEW_ASSIGNED'),operatorId:wrong?id(7):id(1)},wrong?{}:{etag:'"AAAAAAAAAAI="'});
    await s.flush();assert.ok(!find(s,'survey-open-decline'));assert.ok(!find(s,'survey-accept-task'));s.unmount();
  }
});
test('UI02A submitted task retains independent lost ACK reconciliation only',async()=>{
  const s=detail(fixture('SUBMITTED'),{pending:{replayEtag:'"AAAAAAAAAAE="'}});await s.flush();
  assert.match(text(s),/Đã nộp/);assert.ok(find(s,'survey-reconcile-response'));assert.ok(!find(s,'survey-open-decline'));s.unmount();
});
test('UI02A captured decline handler cannot submit after focus changes to SUBMITTED',async()=>{
  const data=fixture('NEW_ASSIGNED');let calls=0;
  const s=detail(data,{dispatch:async()=>{calls++;}});await s.flush();s.tap('survey-open-decline');await s.flush();
  const disabled=find(s,'survey-decline-task');assert.equal(disabled.props.disabled,true);disabled.props.onPress();
  find(s,'survey-decline-reason').props.onChangeText('Gió mạnh');await s.flush();
  const submit=find(s,'survey-decline-task');s.blur();data.status='SUBMITTED';submit.props.onPress();await s.flush();
  assert.equal(calls,0);s.unmount();
});

test('UI02A work bands preserve wire values and reject unknown values before display',async()=>{
  for(const value of ['SURFACE','LEFT_EDGE','RIGHT_EDGE','FUTURE','toString','__proto__']){
    const s=drone('home'),data=fixture('SUBMITTED');data.scope[0].targetBand=value;
    s.h.client.get=async()=>({data:{schemaVersion:'anh01.survey-work.v1',scopeVersion:data.version,task:data,geometryRefs:[]}});
    const api=s.h.load('src/api/droneSurveyResources.ts');
    const work=api.readSurveyWorkPackage({projectId:data.projectId,taskId:data.id,actorId:data.operatorId,isCurrent:()=>true,signal:new AbortController().signal});
    if(['SURFACE','LEFT_EDGE','RIGHT_EDGE'].includes(value))assert.equal(api.projectSurveyWork(await work).bands[0],value);
    else await assert.rejects(work,/survey_work_scope/);
    assert.equal(data.scope[0].targetBand,value);s.unmount();
  }
});

test('UI02A Home uses neutral mission heading and no Base64 version on card', async () => {
  const s=drone('home');
  s.h.client.get=async()=>({data:{items:[{...fixture('IN_PROGRESS'),projectName:'Tuyến ĐH.05'}],nextCursor:null,asOf:new Date().toISOString()}});
  s.render(); await s.flush();
  assert.match(text(s), /Chuyến bay khảo sát/);
  assert.match(text(s), /Tuyến ĐH\.05/);
  assert.doesNotMatch(JSON.stringify(s.nodes().filter(n => n.type === 'Text')), /Việc cần làm|AAAAAAAAAAE=/);
  s.unmount();
});

test('UI02A saved work shows assigned bands without invented media; Profile labels local queue',async()=>{
  const s=drone('request-detail',{}, {expose:'SurveyTaskDetail',exportName:'SurveyTaskDetail',
    props:{params:{projectId:task.projectId,surveyTaskId:task.id}},modules:{
      '../../src/api/operatorOfflineCache':{operatorCachedNotice:()=> 'Offline',readOperatorSnapshot:async()=>({
        data:fixture('SUBMITTED'),etag:null,cachedAt:'2026-12-20T00:00:00Z',work:{segmentCount:3,bands:['SURFACE','LEFT_EDGE','RIGHT_EDGE']},
      })},
    }});
  s.render();await s.flush();assert.doesNotMatch(text(s),/DSM|OpenDroneMap|orthomosaic|SfM|SRT|GPS|dữ liệu hành trình/);
  assert.match(text(s),/Mặt đường · Mép trái · Mép phải/);assert.ok(!find(s,'survey-open-map'));s.unmount();
  const p = drone('profile'); p.render(); await p.flush(); assert.match(text(p), /Hàng đợi trên thiết bị/); assert.doesNotMatch(text(p), /Cài đặt đồng bộ ngoại tuyến/); p.unmount();
});
