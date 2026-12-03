const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const moduleScope={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/utils/crew-position-proof.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:moduleScope,exports:moduleScope.exports,require:()=>({isCrewResourceId:v=>typeof v==='string'&&v.startsWith('id-')})});
const {crewPositionSources:sources,chooseCrewPosition:choose}=moduleScope.exports;
const positionError=(...args)=>moduleScope.exports.crewPositionInputError(...args);
const task={id:'id-task',projectId:'id-project',routeVersionId:'id-route',segmentSetId:'id-set',slabId:null,layoutRevisionId:null};
const geometry={taskId:task.id,projectId:task.projectId,routeVersionId:task.routeVersionId,segmentSetId:task.segmentSetId,segments:[{id:'id-segment',fromOffsetMeters:0,toOffsetMeters:100}]};
test('position sources follow pinned slab rather than offering an unusable route checklist',()=>{
 const s=sources({...task,slabId:'slab-A',layoutRevisionId:'id-layout'},geometry);
 assert.equal(s.choices.map(x=>x.value).join(','),'SLAB_MARKINGS_CONFIRMED');
 assert.equal(sources({...task,slabId:'slab-A'},geometry).choices.length,0);
});
test('segment checklist requires geometry bound to this exact task and route',()=>{
 assert.ok(sources(task,geometry).choices.some(x=>x.value==='SEGMENT_MARKINGS_CONFIRMED'));
 for(const key of ['taskId','projectId','routeVersionId','segmentSetId'])assert.equal(sources(task,{...geometry,[key]:'other'}).segments.length,0);
 assert.equal(sources(task,{...geometry,segments:[{id:'id-segment',fromOffsetMeters:100,toOffsetMeters:0}]}).segments.length,0);
 assert.equal(sources(task,null).choices.map(x=>x.value).join(','),'ROUTE_CHAINAGE_MARKINGS_CONFIRMED');
});
test('position editor offers only real comparison sources without an unknown radio or default confirmation',()=>{
 assert.equal(sources(task,geometry).choices.map(x=>x.value).join(','),'ROUTE_CHAINAGE_MARKINGS_CONFIRMED,SEGMENT_MARKINGS_CONFIRMED');
 for(const [t,g] of [[task,geometry],[task,null],[null,null],[{...task,routeVersionId:null},null]]){
  const result=sources(t,g);
  assert.equal(result.choices.some(x=>x.value==='UNKNOWN'||x.label==='Chưa xác định'),false);
 }
 assert.equal(sources(null,null).choices.length,0);
 assert.equal(choose(task,'UNKNOWN'),null,'legacy unknown keeps its incomplete meaning');
});
test('position selection pins real task route without inventing an observed offset or slab',()=>{
 const proof=choose(task,'ROUTE_CHAINAGE_MARKINGS_CONFIRMED');
 assert.equal(proof.observedRouteVersionId,task.routeVersionId);assert.equal(proof.observedChainageMeters,undefined);
 assert.equal(choose(task,'SLAB_MARKINGS_CONFIRMED').observedSlabId,undefined);assert.equal(choose(task,'UNKNOWN'),null);
});
test('position editor explains missing chainage and checks the selected source range without inventing a value',()=>{
 const proof={kind:'POSITION_CHECKLIST',checklist:'SEGMENT_MARKINGS_CONFIRMED',observedSegmentId:'id-segment'};
 assert.equal(positionError(proof,'',geometry.segments),'Nhập lý trình trong khoảng 0–100 m.');
 for(const value of ['0','50','100','12,5'])assert.equal(positionError(proof,value,geometry.segments),null);
 for(const value of ['101','-1','abc'])assert.equal(positionError(proof,value,geometry.segments),'Nhập lý trình trong khoảng 0–100 m.');
 assert.equal(positionError({...proof,observedSegmentId:undefined},'50',geometry.segments),'Chọn phân đoạn đã đối chiếu.');
 assert.equal(positionError(choose(task,'ROUTE_CHAINAGE_MARKINGS_CONFIRMED'),'',[]),'Nhập lý trình quan sát thực tế.');
 assert.equal(positionError(null,'',[]),null,'unknown remains a valid incomplete draft');
 assert.equal(proof.observedChainageMeters,undefined);
});
