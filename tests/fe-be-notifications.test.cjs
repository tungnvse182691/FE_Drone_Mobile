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

test('Crew notice replaces the prior access message when the open check finds a revoked assignment', async () => {
 const { screen } = require('./helpers/roadfe-screen.cjs');
 const owner = { actor: id(1), role: 'REPAIR_CREW', environment: 'fixture', scope: 'session' };
 const target = { kind: 'crew-assignment-ended', projectId: id(3), taskId: id(6) };
 const item = {
  ...fixture().detail,
  message: 'Your measurement task was reassigned. Your assignment has ended.',
  metadata: { taskId: target.taskId, taskCode: target.taskId },
 };
 const endedMessage = 'Công việc đã được luân chuyển';
 const currentMessage = /Bạn hiện có quyền xem nhiệm vụ/;
 let detail, readDetail, opening;
 const reads = [];
 const scopeReads = [];
 const invalidations = [];
 const ui = screen('app/(crew)/notifications.tsx', {
  expose: 'CrewNotificationsContent', exportName: 'CrewNotificationsContent',
  props: { enabled: true, cacheScope: ['fixture', 'session'] },
  modules: {
   '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
   '../../src/components/Card': { Card: 'Card' },
   './tasks': { crewDateTime: () => '09:00' },
   '../../src/api/crewApi': {
    isCrewResourceId: value => value === target.projectId || value === target.taskId,
   },
   '../../src/api/crewInspectionTaskRead': {
    readAssignedCrewInspectionTask: async (identity, projectId, taskId) => {
     assert.equal(identity, owner);
     reads.push([projectId, taskId]);
     if (reads.length === 3) throw { response: { status: 403, data: { code: 'access_forbidden' } } };
     if (reads.length > 3) throw { response: { status: 403, data: { code: 'field_assignment_reassigned' } } };
     return { data: { projectId, id: taskId, assignedToUserId: owner.actor } };
    },
   },
   '../../src/api/crewTaskR4AuthorityRead': {
    readCrewR4TaskAuthority: async () => { throw Error('R4 M02 must not be used'); },
   },
   '../../src/api/crewAssignmentAuthority': {
    CREW_ASSIGNMENT_ENDED: endedMessage,
    isCrewAssignmentEnded: error => error?.response?.status === 403 && error.response.data.code === 'field_assignment_reassigned',
   },
   '../../src/api/crewAssignmentNotice': { markCrewAssignmentNoticeRead: () => { throw Error('No mutation in read flow'); } },
   '../../src/api/notificationsApi': { readNotificationTarget: async noticeId => { scopeReads.push(noticeId); return target; } },
   '../../src/offline/upload-queue': { currentQueueIdentity: () => owner, sameQueueIdentity: value => value === owner },
   '../../src/utils/crewTaskOpenTrace': { crewTaskOpenParam: () => ({}) },
  },
  moduleFactories: {
   '@tanstack/react-query': ({ react }) => ({
    useQueryClient: () => ({ invalidateQueries: ({ queryKey }) => invalidations.push(Array.from(queryKey)) }),
    useInfiniteQuery: () => ({ data: { pages: [{ items: [item] }] } }),
    useQuery: ({ queryFn }) => {
     readDetail = queryFn;
     return { isSuccess: !!detail, data: detail };
    },
    useMutation: ({ mutationFn, onSuccess }) => {
     const [error, setError] = react.useState(null);
     return {
      isError: !!error, error, reset: () => setError(null),
      mutate: input => {
       opening = mutationFn(input).then(value => onSuccess?.(value, input), setError);
      },
     };
    },
   }),
  },
 });
 const text = () => ui.nodes().filter(node => node.type === 'Text').map(node => node.props.children.flat(Infinity).join(''));
 const copyTarget = () => ui.nodes().find(node => node.props.accessibilityHint === 'Nhấn giữ để xem và sao chép mã đầy đủ');
 try {
  ui.render();
  ui.nodes().find(node => node.props.accessibilityState?.expanded === false).props.onPress();
  ui.render();
  detail = await readDetail();
  ui.render();
  assert.match(text().join('\n'), currentMessage);
  assert.ok(text().includes('Nhiệm vụ hiện trường'));
  assert.ok(text().every(value => !value.includes('00000006')));
  assert.equal(copyTarget(), undefined);
  item.metadata = { ...item.metadata, taskCode: 'K7M3P' };
  ui.render();
  assert.equal(copyTarget()?.props.accessibilityLabel, 'K7M3P');
  ui.press('Xem nhiệm vụ');
  await opening;
  ui.render();
  assert.equal(ui.nav.length, 1);
  assert.equal(ui.nav[0].params.id, target.taskId);
  assert.equal(ui.nav[0].params.projectId, target.projectId);
  ui.press('Xem nhiệm vụ');
  await opening;
  ui.render();
  assert.equal(ui.nav.length, 1);
  assert.match(text().join('\n'), /Chưa mở được nhiệm vụ/);
  assert.doesNotMatch(text().join('\n'), currentMessage);
  assert.equal(invalidations.length, 0);
  ui.press('Xem nhiệm vụ');
  await opening;
  ui.render();
  assert.deepEqual(reads, Array(4).fill([target.projectId, target.taskId]));
  assert.deepEqual(scopeReads, Array(4).fill(item.id));
  assert.deepEqual(invalidations, [['crew-inbox', JSON.stringify(['session', 'fixture'])]]);
  assert.equal(ui.nav.length, 1);
  assert.ok(!ui.nodes().some(node => node.props.title === 'Xem nhiệm vụ'));
  assert.ok(ui.nodes().some(node => node.props.title === 'Đánh dấu đã đọc'));
  assert.doesNotMatch(text().join('\n'), currentMessage);
  assert.equal(text().filter(line => line.startsWith(endedMessage)).length, 1);
  assert.ok(text().some(line => line.includes('dữ liệu chưa đồng bộ vẫn được giữ')));
 } finally {
  ui.unmount();
 }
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
