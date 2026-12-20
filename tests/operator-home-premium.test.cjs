const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');

const id = n => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const actor = id(1);
const asOf = '2026-12-20T17:05:00Z';
const task = (n, status, dueAt) => ({
 id: id(n), projectId: id(2), operatorId: actor, status, dueAt, projectName: `Tuyến ${n}`,
});

class HomeDate extends Date {
 constructor(...args) { super(...(args.length ? args : [asOf])); }
 static now() { return Date.parse(asOf); }
}

function drone(file,extra={}) {
 const component=name=>({[name]:name});
 const s=screen(`app/(drone)/${file}.tsx`,{...extra,modules:{
  '../../src/components/AppHeader':component('AppHeader'),
  '../../src/components/Card':component('Card'),
  '../../src/components/AnimatedPressable':component('AnimatedPressable'),
  '../../src/components/EmptyState':component('EmptyState'),
  ...(extra.modules??{}),
 }});
 s.h.login('DRONE_OPERATOR',actor);
 return s;
}

test('Operator Home isolates legacy B6 production entrypoints',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app/(drone)/home.tsx'),'utf8');
 for(const token of ['droneB6Api','listDroneMissionsM15','missionId','legId','uploadTargetId','b6-']){
  assert.doesNotMatch(source,new RegExp(token.replace('-', '\\-')),`unexpected Home reference: ${token}`);
 }
});

test('Operator Home loads all task pages and binds progress, filters and week dates to the same task list',async ()=>{
 const s=drone('home',{timers:{Date:HomeDate}});
 const waiting=task(3,'NEW_ASSIGNED','2026-12-20T17:00:00Z');
 const priorDay=task(4,'ACCEPTED','2026-12-20T16:59:59Z');
 const supplement=task(5,'SUPPLEMENT_REQUIRED','2026-12-21T01:00:00Z');
 const noDue=task(6,'REASSIGNED',null);
 const submitted=task(7,'SUBMITTED','2026-12-21T02:00:00Z');
 const cancelled=task(8,'CANCELLED','2026-12-21T02:00:00Z');
 const calls=[];
 s.h.client.get=async(url,{params})=>{
  calls.push([url,params.cursor]);
  if(url==='/me/survey-tasks'){
   return {data:params.cursor
    ? {asOf,items:[waiting,noDue,submitted,cancelled],nextCursor:null}
    : {asOf,items:[waiting,priorDay,supplement],nextCursor:'next'}};
  }
  assert.equal(url,`/survey-tasks/${supplement.id}/datasets`);
  return {data:{items:[{id:id(10),surveyTaskId:supplement.id,submittedAt:asOf},
   {id:id(11),surveyTaskId:supplement.id,submittedAt:asOf}],nextCursor:null}};
 };
 s.render();
 await s.flush();
 const node=testID=>s.nodes().find(n=>n.props?.testID===testID);
 const rows=()=>s.nodes().filter(n=>n.props?.testID?.startsWith('survey-home-mission-'));
 assert.ok(node('survey-home-progress'));
 assert.ok(node('survey-week-calendar'));
 assert.ok(node('survey-quick-accept'));
 assert.equal(node('survey-scope-gap').props.accessibilityLabel,'Quá hạn: 2');
 assert.equal(node('survey-scope-waiting').props.accessibilityLabel,'Chờ nhận: 2');
 assert.equal(node('survey-scope-nodue').props.accessibilityLabel,'Chưa có hạn: 1');
 assert.equal(s.nodes().find(n=>n.props?.accessibilityRole==='progressbar').props.accessibilityLabel,'Tiến độ hôm nay 2 trên 3');
 assert.equal(rows().length,4);
 node('survey-scope-gap').props.onPress();
 s.render();
 assert.deepEqual(rows().map(n=>n.props.testID),[priorDay,waiting].map(t=>`survey-home-mission-${t.projectId}-${t.id}`));
 node('survey-scope-nodue').props.onPress();
 s.render();
 assert.equal(rows().length,1);
 rows()[0].props.onPress();
 assert.equal(s.nav.at(-1).params.surveyTaskId,noDue.id);
 node('survey-cal-prev').props.onPress();
 s.render();
 node('survey-cal-day-6').props.onPress();
 s.render();
 assert.equal(rows().length,1);
 assert.ok(rows()[0].props.testID.endsWith(priorDay.id));
 node('open-survey-tasks').props.onPress();
 assert.equal(s.nav.at(-1),'/(drone)/requests');
 assert.doesNotMatch(JSON.stringify(s.nav),/missionId|legId|uploadTargetId/);
 assert.deepEqual(calls,[['/me/survey-tasks',undefined],['/me/survey-tasks','next'],[`/survey-tasks/${supplement.id}/datasets`,undefined]]);
 s.unmount();
});

test('Operator Home displays partial data and retries a denied or incomplete dataset read',async ()=>{
 const s=drone('home',{timers:{Date:HomeDate}});
 const supplement=task(3,'SUPPLEMENT_REQUIRED','2026-12-20T17:00:00Z');
 const datasetCalls=[];
 let denied=true;
 s.h.client.get=async(url,{params})=>{
  if(url==='/me/survey-tasks')return {data:{asOf,items:[supplement],nextCursor:null}};
  assert.equal(url,`/survey-tasks/${supplement.id}/datasets`);
  datasetCalls.push(params.cursor);
  if(denied)throw Object.assign(new Error('forbidden'),{response:{status:403}});
  return {data:params.cursor
   ? {items:[{id:id(10),surveyTaskId:supplement.id,submittedAt:asOf}],nextCursor:null}
   : {items:[{id:id(11),surveyTaskId:supplement.id,submittedAt:null}],nextCursor:'dataset-next'}};
 };
 s.render();
 await s.flush();
 const node=testID=>s.nodes().find(n=>n.props?.testID===testID);
 assert.equal(node('survey-scope-gap').props.disabled,true);
 assert.equal(node('survey-scope-gap').props.accessibilityLabel,'Quá hạn: —');
 assert.equal(s.nodes().some(n=>n.props?.accessibilityRole==='progressbar'),false);
 assert.ok(node('survey-week-calendar'));
 denied=false;
 node('survey-home-retry-metrics').props.onPress();
 await s.flush();
 assert.deepEqual(datasetCalls,[undefined,undefined,'dataset-next']);
 assert.equal(node('survey-scope-gap').props.accessibilityLabel,'Quá hạn: 0');
 assert.equal(s.nodes().find(n=>n.props?.accessibilityRole==='progressbar').props.accessibilityLabel,'Tiến độ hôm nay 1 trên 1');
 s.unmount();
});

test('Operator Home rejects a repeated task cursor and drops pages after an environment change',async ()=>{
 const s=drone('home',{timers:{Date:HomeDate}});
 let calls=0;
 const pending=deferred();
 s.h.client.get=async()=>{
  calls++;
  if(calls<=2)return {data:{asOf,items:[],nextCursor:'repeated'}};
  return calls===3 ? pending.promise : {data:{asOf,items:[],nextCursor:null}};
 };
 s.render();
 await s.flush();
 const node=testID=>s.nodes().find(n=>n.props?.testID===testID);
 assert.equal(calls,2);
 assert.ok(node('survey-home-retry'));
 node('survey-home-retry').props.onPress();
 s.h.client.defaults.baseURL='another-environment';
 pending.resolve({data:{asOf,items:[task(11,'ACCEPTED',null)],nextCursor:null}});
 await s.flush();
 assert.equal(s.nodes().some(n=>n.props?.testID?.endsWith(id(11))),false);
 s.unmount();
});

test('Operator Home checks submission time when a later page crosses the overdue reference time',async ()=>{
 const s=drone('home',{timers:{Date:HomeDate}});
 const late=task(3,'SUBMITTED','2026-12-20T17:00:00Z');
 const later='2026-12-20T17:06:00Z';
 s.h.client.get=async(url,{params})=>{
  if(url==='/me/survey-tasks')return {data:params.cursor
   ? {asOf:later,items:[late],nextCursor:null}
   : {asOf,items:[],nextCursor:'next'}};
  assert.equal(url,`/survey-tasks/${late.id}/datasets`);
  return {data:{items:[{id:id(10),surveyTaskId:late.id,submittedAt:later}],nextCursor:null}};
 };
 s.render();
 await s.flush();
 const node=testID=>s.nodes().find(n=>n.props?.testID===testID);
 assert.equal(node('survey-scope-gap').props.accessibilityLabel,'Quá hạn: 1');
 node('survey-scope-gap').props.onPress();
 s.render();
 assert.ok(node(`survey-home-mission-${late.projectId}-${late.id}`));
 s.unmount();
});
