const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner={actor:id(1),role:'REPAIR_CREW'},project=id(2),group=id(3);
const member={crewId:owner.actor,itemId:id(4),packageId:id(5),taskId:id(6),assignmentId:id(7),itemVersion:'version',confirmed:false};
const data={projectId:project,id:group,name:'G',visibility:'ASSIGNED_MEMBERS_ONLY',members:[member]};
let response,calls=[];
const deps={'./client':{apiClient:{get:async(...args)=>{calls.push(args);return {data:response};}}},
  './crewGroupBatch':{readForCrew:(_,signal,fn)=>fn()},'./crewApi':{isCrewResourceId:v=>typeof v==='string'&&v.length===36},
  '../constants/routes':{CREW_WO_DETAIL:'wo-detail'}};
const api={};new Function('exports','require',ts.transpileModule(fs.readFileSync('src/api/crewNormalDispatch.ts','utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(api,n=>deps[n]);
test('M22 scoped list, server cursor and fresh detail use real member identifiers',async()=>{
  response={items:[data],nextAfterGroupId:id(9),limit:20};
  const page=await api.normalPage(owner,project);
  response={items:[],nextAfterGroupId:null,limit:20};
  await api.normalPage(owner,project,page.nextAfterGroupId);
  assert.equal(calls[1][0],'/projects/'+project+'/normal-dispatch-groups');
  assert.deepEqual(calls[1][1].params,{limit:20,afterGroupId:id(9)});
  response=data;
  const detail=await api.normalDetail(owner,project,group);
  assert.equal(calls[2][0],'/projects/'+project+'/normal-dispatch-groups/'+group);
  assert.deepEqual(api.normalRoute(detail,member).params,{projectId:project,id:member.taskId,assignmentId:member.assignmentId,
    normalItemId:member.itemId,normalPackageId:member.packageId});
  assert.equal(api.normalRoute(detail,{...member,assignmentId:null}),null);
});
test('M22 rejects leaked membership, wrong project, group or visibility',async()=>{
  for(const bad of [{visibility:'FULL'},{projectId:id(10)},{id:id(11)},{members:[{...member,crewId:id(12)}]}]){
    response={...data,...bad};await assert.rejects(api.normalDetail(owner,project,group));
  }
});
