const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load, api, detail, actor, mount } = require('./helpers/crew-r4-repair.cjs');
const a = api();
const bound = load('src/api/crewBoundRepair.ts', { './crewApi': a });
test('M22 and T06D real detail query checks actor, assignment, task, package and item without GPS or WO',async()=>{
  const task=detail(), owner={actor,role:'REPAIR_CREW',scope:'login',environment:'env'};
  let query,session=true,guest=false,swap=false,reply=task,reads=0;
  const useAuthStore=()=>({user:guest?null:{role_code:owner.role}});
  useAuthStore.subscribe=()=>()=>{};
  const react={createElement:(type,props,...children)=>({type,props,children})};
  const panel=load('src/components/crew/CrewInspectionTaskReadPanel.tsx',{
    react,'react-native':{StyleSheet:{create:x=>x}},'../../design-tokens':{warmColors:{},spacing:{},warmTypography:{}},
    '../../types/enums':{RoleCode:{REPAIR_CREW:owner.role}},'../../store/auth':{useAuthStore},
    '../../offline/upload-queue':{currentQueueIdentity:()=>owner,sameQueueIdentity:()=>session},
    '../../hooks/useCrewR4TaskFlow':{detectCrewR4Online:()=>true},
    '../../api/crewApi':{...a,getFieldInspectionTaskDetailReal:async(p,t)=>{
      reads++;assert.equal(p,task.projectId);assert.equal(t,task.id);if(swap)session=false;
      return {data:reply,etag:'"'+task.version+'"'};
    }},
    './crewHomeTones':{crewTaskKindPresentation:()=>({title:'Nhiệm vụ'})},
    '@tanstack/react-query':{useQuery:q=>{query=q;return {isPending:true};}},
  });
  const props={projectId:task.projectId,taskId:task.id,assignmentId:task.assignmentId,
    normalPackageId:task.repairContext.packageId,normalItemId:task.repairContext.itemId};
  const read=()=>query.queryFn({signal:new AbortController().signal});
  for(const patch of [{taskId:''},{projectId:''},{assignmentId:''}]){
    panel.CrewInspectionTaskReadPanel({...props,...patch});assert.equal(query.enabled,false);
  }
  guest=true;panel.CrewInspectionTaskReadPanel(props);assert.equal(query.enabled,false);assert.equal(reads,0);
  guest=false;panel.CrewInspectionTaskReadPanel(props);assert.equal(await read(),task);
  for(const patch of [{assignmentId:actor},{assignedToUserId:task.id},{id:actor},{mode:'CONDITIONAL_FT'},
    {repairContext:{...task.repairContext,itemId:actor}},{repairContext:{...task.repairContext,packageId:actor}}]){
    reply={...task,...patch};await assert.rejects(read());
  }
  reply=task;swap=true;await assert.rejects(read(),/superseded/);
});
for(const mode of ['NORMAL','CONDITIONAL_FT']){
  function task(status){
    const t={...detail(),mode,status,purpose:'PostRepair',firstStartOriginId:actor};
    Object.assign(t.repairContext,{mode:mode==='NORMAL'?'NORMAL':'FAST_TRACK',status:'InProgress'});
    return t;
  }
  for(const [operation,title,step] of [['finish','Kết thúc thi công','start'],['claim','Lập hồ sơ sau sửa chữa','finish'],['attempt','Nộp kết quả sửa chữa','finish']])
    test('T06 R4 '+mode+' explicit '+operation,async()=>{
      const h=mount(task(operation==='attempt'?'Submitted':'InProgress'),{operation:step,phase:'CONFIRMED'},
        operation==='attempt'?{captures:[],measurements:[],repairClaim:{},command:{phase:'confirmed'}}:undefined);
      await h.flush();assert.deepEqual(h.calls,[]);await h.press(title);assert.deepEqual(h.calls,[[operation]]);
    });
  for(const phase of ['PENDING','ACKNOWLEDGED','REJECTED'])test('T06 R4 '+mode+' blocks replacement '+phase,async()=>{
    const h=mount(task('InProgress'),{operation:'start',phase,key:'stable'});await h.flush();
    assert.deepEqual(h.calls,[]);assert.deepEqual(h.titles(),phase==='REJECTED'?[]:['Đối chiếu và thử lại lệnh sửa chữa']);
  });
  for(const status of ['Submitted','SupplementRequired','Completed','InProgress'])test('T06 R4 '+mode+' '+status+' alone cannot authorize supplement',async()=>{
    const t=task(status);t.repairContext.status='Submitted';
    const h=mount(t,{operation:'attempt',phase:'CONFIRMED'},{measurements:[],captures:[],command:{phase:'confirmed'},result:{id:actor}});
    await h.flush();assert.deepEqual(h.calls,[]);assert.deepEqual(h.titles(),[]);
  });
  test('T06 R4 '+mode+' requires current review for revision and separate intake',async()=>{
    const t=task('SupplementRequired');t.repairContext.status='Submitted';
    t.repairContext.attempt={attemptId:t.id,effectiveSubmissionId:actor,review:{reviewId:t.projectId,decision:'SUPPLEMENT'}};
    for(const revision of [false,true]){
      const h=mount(t,{operation:'attempt',phase:'CONFIRMED'},{measurements:[],captures:[],command:{phase:'confirmed'},
        result:{id:revision?t.id:actor},supplement:revision?{}:null});
      await h.flush();assert.deepEqual(h.calls,[]);await h.press(revision?'Gửi bổ sung sửa chữa':'Bổ sung hồ sơ sửa chữa');
      assert.deepEqual(h.calls,[[revision?'supplement':'revision']]);
    }
  });
}
for(const mode of ['NORMAL','CONDITIONAL_FT']) test(mode+' mounts guarded start, prevents duplicates and blocks reassignment',async()=>{
  const t={...detail(),mode,status:'InProgress',firstStartOriginId:actor};
  if(mode!=='NORMAL') t.repairContext.mode='FAST_TRACK';
  const last={operation:'assessment',phase:'CONFIRMED',receipt:{data:{readiness:'READY'}}};
  for(const changed of [false,true]){
    const h=mount(t,last);await h.flush();if(changed)h.change();
    await h.press('Bắt đầu thi công');assert.deepEqual(h.calls,changed?[]:[['start']]);
  }
  const retry=mount(t,{operation:'start',key:'stable',phase:'PENDING'},undefined,true);
  await retry.flush();await retry.press('Đối chiếu và thử lại lệnh sửa chữa');
  assert.deepEqual(retry.calls,[['recover','stable']]);
});
for (const mode of ['NORMAL','CONDITIONAL_FT']) {
  test(mode+' bound task admits only current assignment and item', () => {
    const t = detail();
    t.mode = mode;
    if(mode !== 'NORMAL') t.repairContext.mode = 'FAST_TRACK';
    const key = bound.repairAnchor(t,actor);
    assert.ok(key);
    for(const patch of [{mode:'MEASURE_ONLY'},{repairContext:null},{assignedToUserId:t.id},
      {repairContext:{...t.repairContext,status:'Cancelled'}}])
      assert.equal(bound.repairAnchor({...t,...patch},actor),null);
    for(const patch of [{assignmentId:t.id},{id:t.projectId},{projectId:t.id},
      {repairContext:{...t.repairContext,bindingId:t.id}}])
      assert.notEqual(bound.repairAnchor({...t,...patch},actor),key);
  });
}
test('M22 inbox forwards task and assignment to checked sheet, not group identity',()=>{
  for(const route of ['home','tasks']){
    const source=fs.readFileSync('app/(crew)/'+route+'.tsx','utf8');
    assert.match(source,/setSelectedDetail\(\{ id: task.id, projectId: task.projectId, assignmentId: task.assignmentId/);
    assert.match(source,/taskId=\{selectedDetail.id\}\s+assignmentId=\{selectedDetail.assignmentId\}/);
  }
  for(const file of ['CrewInspectionTaskReadPanel','CrewR4TaskWorkflowPanel']){
    const source=fs.readFileSync('src/components/crew/'+file+'.tsx','utf8');
    assert.match(source,/assignmentId\.toLowerCase\(\) !== assignmentId\.toLowerCase/);
    assert.match(source,/<CrewBoundRepair/);
  }
});
