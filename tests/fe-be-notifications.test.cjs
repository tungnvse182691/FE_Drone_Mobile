const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function presentation(message,metadata){
 const m={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/crew/notificationPresentation.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:m,exports:m.exports});
 return m.exports.crewNotificationPresentation(message,metadata);
}
test('Crew notice display translates only exact known generic messages, never guesses permission from text',()=>{
 const shown=presentation('A task has been assigned. Open the protected task to review its current scope.');
 assert.equal(shown.title,'Nhiệm vụ được giao');assert.match(shown.body,/phạm vi/);
 assert.deepEqual(Object.keys(shown).sort(),['appearance','body','title']);
 assert.equal(shown.appearance,'assigned');
 const ended=presentation('Your measurement task was reassigned. Your assignment has ended.');
 assert.equal(ended.title,'Đã kết thúc lượt giao');assert.match(ended.body,/luân chuyển/);
 assert.equal(ended.appearance,'ended');
 const overdue=presentation('A business deadline has passed. This notification does not approve or close any work.');
 assert.match(overdue.body,/không phê duyệt hay đóng/);
 assert.equal(overdue.appearance,'overdue');
 const revision=presentation('A task requires additional evidence or rework. Open the protected task for details.');
 assert.equal(revision.appearance,'revision');
 assert.equal(presentation('A task submission is awaiting project manager review.').appearance,'review');
 assert.equal(presentation('The project manager has confirmed fast-track work. This information does not request normal-mode approval.').appearance,'confirmed');
});
test('Crew notice display preserves unknown, custom and near-match messages in full',()=>{
 for(const message of ['A task has been assigned. Custom instructions.', 'Thông báo riêng '+ 'x'.repeat(2000), '__proto__', '']){
  const shown=presentation(message);assert.equal(shown.body,message);assert.equal(shown.title,'Thông báo nhiệm vụ');assert.equal(shown.appearance,'general');
 }
});
test('Crew notice uses verified event presentation and keeps custom copy and legacy fallbacks',()=>{
 const message='A task has been assigned. Open the protected task to review its current scope.';
 assert.equal(presentation(message,null).appearance,'assigned');
 assert.equal(presentation(message,{eventCode:null,senderKind:null}).appearance,'assigned');
 const verified=presentation('Nội dung riêng',{eventCode:'field.task.supplement_requested.v1',senderKind:'SYSTEM'});
 assert.equal(verified.appearance,'revision');
 assert.equal(verified.body,'Nội dung riêng');
 assert.equal(presentation(message,{eventCode:'future.event.v1'}).appearance,'general');
});
function fixture(role='REPAIR_CREW'){
 let actor=id(1),session='session',environment='fixture',respond;const listeners=new Set(),calls=[];
 const detail={id:id(2),message:'Misleading task '+id(99),resourceId:id(99),read:false,occurredAt:'2026-11-22T00:00:00Z',version:'v1'};
 const scope={notificationId:id(2),projectId:id(3),occurrenceId:id(4),classification:'CURRENT',sourceKind:'RepairWork',sourceId:id(5),eventType:'hash-not-navigation',resolverVersion:'v1',eventCode:'repair.work.assigned.v1',taskId:id(6),taskProjectId:id(3)};
 respond=async path=>({data:path.endsWith('/scope')?scope:path.includes('?')?{items:[detail],nextCursor:null,asOf:detail.occurredAt}:detail,headers:{etag:'"v1"'}});
 const auth={getState:()=>({user:{id:actor,role_code:role},status:'AUTHENTICATED',token:session}),subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
 const client={defaults:{get baseURL(){return environment;}},get:async path=>{calls.push(path);return respond(path);},post(){throw Error('unexpected mutation');}};
 const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/notificationsApi.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:m,exports:m.exports,require:n=>n==='./client'?{apiClient:client}:n==='../store/auth'?{useAuthStore:auth}:n==='./authApi'?{passwordSessionIdentity:()=>JSON.stringify([actor,session])}:n==='./droneDatasetWorkflow'?{isDroneResourceId:v=>typeof v==='string'&&/^[0-9a-f-]{36}$/i.test(v)}:{}});
 return {...m.exports,scope,detail,calls,listeners,respond:f=>respond=f,bounce:()=>{actor=id(99);listeners.forEach(f=>f());actor=id(1);},environment:()=>environment='changed'};
}
test('FE4 reads notifications and fresh verified RepairWork target uses task IDs, never resourceId/item/message',async()=>{
 const h=fixture();const page=await h.listNotifications(null,25);assert.equal(page.items.length,1);
 const target=await h.readNotificationTarget(id(2));assert.equal(target.kind,'crew-task');assert.equal(target.taskId,id(6));assert.equal(target.projectId,id(3));
 assert.ok(h.calls.includes(`/notifications/${id(2)}/scope`));assert.equal(h.listeners.size,0);
});
test('Notification list and detail preserve optional metadata and never use it as routing authority',async()=>{
 const h=fixture();
 assert.equal((await h.listNotifications()).items[0].metadata,undefined);
 h.detail.metadata=null;
 assert.equal((await h.readNotification(id(2))).data.metadata,null);
 h.detail.metadata={eventCode:'field.task.assigned.v1',senderKind:'SYSTEM',taskId:id(91),taskProjectId:id(92),taskCode:'FIELD-QA-001'};
 const page=await h.listNotifications('old+cursor');
 assert.equal(page.items[0].metadata.taskCode,'FIELD-QA-001');
 assert.equal(h.calls.at(-1),'/notifications?limit=25&cursor=old%2Bcursor');
 assert.equal((await h.readNotification(id(2))).data.metadata,h.detail.metadata);
 assert.equal((await h.readNotificationTarget(id(2))).taskId,id(6));
 h.scope.eventCode=null;
 assert.equal(await h.readNotificationTarget(id(2)),null);
});
test('Crew assignment-ended scope points to a historical notice, never an active task grant',async()=>{
 const h=fixture();Object.assign(h.scope,{sourceKind:'FieldTask',sourceId:id(6),eventCode:'field.task.assignment_ended.v1'});
 const target=await h.readNotificationTarget(id(2));assert.equal(target.kind,'crew-assignment-ended');assert.equal(target.taskId,id(6));
 h.scope.sourceId=id(8);assert.equal(await h.readNotificationTarget(id(2)),null);
});
test('FE4 exact assessment scope, unknown code and mismatched lineage fail closed',async()=>{
 const h=fixture('DRONE_OPERATOR');Object.assign(h.scope,{sourceKind:'SurveyTask',sourceId:id(6),eventCode:'survey.dataset.assessed.v1',datasetId:id(7),assessmentId:id(8)});
 const target=await h.readNotificationTarget(id(2));assert.equal(target.assessmentId,id(8));assert.equal(target.datasetId,id(7));
 h.scope.assessmentId=null;assert.equal(await h.readNotificationTarget(id(2)),null);
 h.scope.eventCode='future.event';assert.equal(await h.readNotificationTarget(id(2)),null);
 h.scope.notificationId=id(99);await assert.rejects(h.readNotificationTarget(id(2)));
});
test('FE4 revoked source propagates 403/404 without cached route; actor ABA and env switch rejected',async()=>{
 for(const mode of [403,404,'bounce','env']){
  const h=fixture();h.respond(async path=>{if(path.endsWith('/scope')){if(typeof mode==='number')throw {response:{status:mode}};if(mode==='bounce')h.bounce();else h.environment();return {data:h.scope};}return {data:h.detail,headers:{etag:'"v1"'}};});
  await assert.rejects(h.readNotificationTarget(id(2)));assert.equal(h.listeners.size,0);
 }
});
test('FE4 invalid ETag/query/role fail closed and mark-read has zero network capability',async()=>{
 const h=fixture();h.respond(async()=>({data:h.detail,headers:{etag:'W/"v1"'}}));await assert.rejects(h.readNotificationTarget(id(2)));
 await assert.rejects(h.listNotifications(null,101));await assert.rejects(fixture('REPORTER').listNotifications());
 assert.equal(h.notificationMarkReadCapability.enabled,false);assert.equal(typeof h.markNotificationRead,'undefined');
 assert.ok(!fs.readFileSync('src/api/notificationsApi.ts','utf8').includes('apiClient.post'));
});

function pointNotice(role='REPAIR_CREW',eventCode='field.point.stopped.v1',sourceKind='FieldRepairPoint'){
 const h=fixture(role);
 Object.assign(h.scope,{sourceKind,eventCode,taskId:null,taskProjectId:null});
 return h;
}
test('Crew point notices use protected source only for the five assigned Crew events',async()=>{
 for(const event of ['supplement_requested','stopped','result_rejected','disposition','reviewed']){
  const observation=event==='reviewed';
  const eventCode=`field.${observation?'observation':'point'}.${event}.v1`;
  const h=pointNotice('REPAIR_CREW',eventCode,observation?'FieldObservation':'FieldRepairPoint');
  const target=await h.readNotificationTarget(id(2));
  assert.equal(target.kind,'crew-point-source');assert.equal(target.pointId,id(5));assert.equal(target.projectId,id(3));
  assert.notEqual(presentation('Nội dung riêng',{eventCode}).appearance,'general');
  assert.equal(presentation('Nội dung riêng',{eventCode}).body,'Nội dung riêng');
  h.scope.sourceKind=observation?'FieldRepairPoint':'FieldObservation';
  assert.equal(await h.readNotificationTarget(id(2)),null);
 }
 for(const h of [pointNotice('DRONE_OPERATOR'),...['submitted','confirmed','incident','future'].map(e=>pointNotice('REPAIR_CREW',`field.point.${e}.v1`))]){
  assert.equal(await h.readNotificationTarget(id(2)),null);
 }
 for(const delta of [{taskId:id(6)},{occurrenceId:null},{projectId:null}]){
  const h=pointNotice();Object.assign(h.scope,delta);assert.equal(await h.readNotificationTarget(id(2)),null);
 }
});

function notificationModule(file,deps){
 const m={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(`src/api/${file}.ts`,'utf8'),{compilerOptions:{module:1,target:7}}).outputText,
  {module:m,exports:m.exports,require:key=>deps[key]||{}});
 return m.exports;
}
test('Crew opens only the freshly validated v2 point and assigned parent, including reviewed observations',async()=>{
 for(const mode of ['ok','scopeChanged','missing','etag','actor','project','point','lineage','legacy','reassigned']){
  const h=pointNotice('REPAIR_CREW','field.observation.reviewed.v1','FieldObservation');
  const source=await h.readNotificationTarget(id(2)),owner={actor:id(1),role:'REPAIR_CREW'};
  const point={id:id(5),projectId:id(3),parentTaskId:id(6),assignmentId:id(7),crewId:id(1),
   state:'STOPPED',sourceState:'REVIEWED',flowVersion:2,version:'v1',sourceVersion:'v1'};
  if(mode==='scopeChanged')h.scope.sourceId=id(88);
  Object.assign(point,({actor:{crewId:id(8)},project:{projectId:id(88)},point:{id:id(8)},lineage:{assignmentId:null},legacy:{flowVersion:1}})[mode]);
  let requests=0,parents=0;
  const deps={'./notificationsApi':h,'./defectGroups':{readForCrew:(_owner,_signal,read)=>read()},
   './crewApi':{isCrewResourceId:x=>typeof x==='string'&&x.length===36,isRepairItemVersion:x=>x==='v1'},
   './client':{apiClient:{get:async path=>{
    requests++;assert.equal(path,`/projects/${id(3)}/field-repair-points/${id(5)}`);
    if(mode==='missing')throw Error('404');
    return {data:point,headers:{etag:mode==='etag'?undefined:'"v1"'}};
   }}}};
  deps['./crewFieldRepairPointActions']={...notificationModule('crewFieldRepairPoints',deps),readPointParent:async (identity,scope)=>{
   parents++;assert.equal(identity,owner);assert.equal(scope.assignmentId,id(7));assert.equal(scope.taskId,id(6));
   if(mode==='reassigned')throw Error('field_point_parent_locked');
  }};
  const result=notificationModule('crewPointNotification',deps).resolveCrewPointNotification(owner,id(2),source);
  if(mode==='ok')assert.deepEqual({...await result},{id:id(6),projectId:id(3),pointId:id(5),pointAssignmentId:id(7)});
  else await assert.rejects(result);
  assert.equal(requests,mode==='scopeChanged'?0:1);assert.equal(parents,['ok','reassigned'].includes(mode)?1:0);
 }
});
