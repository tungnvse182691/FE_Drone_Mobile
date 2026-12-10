const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const m={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/utils/crew-chainage.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,{module:m,exports:m.exports});
const {crewChainage,compareCrewChainage,crewChainagePin,crewSnapshotChainage,crewSnapshotAssessmentPosition,crewSnapshotSegmentIds}=m.exports;
const id=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4111-8111-${String(n).repeat(12)}`;
const [item,route,segmentSet,project,task,assignment,actor,binding]=[1,2,3,4,5,6,7,8].map(id);
const measure='[Vị trí PM đề xuất v1]\nLý trình (m): 201\nKhoảng cách từ đầu tuyến (m): 200\nPhân đoạn tham khảo: 1\n---\nKiểm tra vết nứt.';
const repair=`[Phạm vi sửa chữa PM giao v1]
Hạng mục: ${item}
Phiên bản tuyến: ${route}
Bộ phân đoạn: ${segmentSet}
Hệ tham chiếu dọc: STATION
Phạm vi dọc từ (m): 201
Phạm vi dọc đến (m): 221
Khoảng cách dọc từ đầu tuyến từ (m): 200
Khoảng cách dọc từ đầu tuyến đến (m): 220
Độ lệch ngang từ (m): -2
Độ lệch ngang đến (m): 3
---
Đối chiếu trước khi sửa.`;
const source={projectId:project,taskId:task,assignmentId:assignment,actorId:actor,taskVersion:'AAAAAAABAAE=',
  routeVersionId:route,segmentSetId:segmentSet,itemId:item,bindingId:binding};
const model=(instructions,mode='NORMAL',overrides={})=>crewChainage(instructions,{...source,mode,...overrides});
const compare=(view,n,pin=crewChainagePin(source),version=route)=>compareCrewChainage(view,{
  kind:'POSITION_CHECKLIST',checklist:'ROUTE_CHAINAGE_MARKINGS_CONFIRMED',observedRouteVersionId:version,observedChainageMeters:n,
},pin);
test('MEASURE_ONLY fixture compares offset instead of station, accepts CRLF and keeps PM prose',()=>{
  const v=model(measure.replaceAll('\n','\r\n'),'MEASURE_ONLY',{itemId:null,bindingId:null});
  assert.equal(v.instructions,'Kiểm tra vết nứt.');
  const pin=crewChainagePin({...source,itemId:null,bindingId:null});
  assert.equal(compare(v,215,pin).meters,15);
  assert.equal(compare(v,200,pin),null);
});
test('Normal and conditional FastTrack use supplied offsets, without conversion or tolerance',()=>{
  for(const mode of ['NORMAL','CONDITIONAL_FT']){
    const view=model(repair,mode);
    assert.equal(view.instructions,'Đối chiếu trước khi sửa.');
    for(const n of [200,215,220])assert.equal(compare(view,n).kind,'inside');
    assert.equal(compare(view,190).meters,10);
    assert.equal(compare(view,225).meters,5);
    assert.equal(compare(view,220.001).kind,'outside');
  }
});
test('Fallback keeps natural and malformed instructions, and never uses mismatched source or frame',()=>{
  for(const text of ['Đi đến mốc 201',repair.replace('---','--'),repair.replace('200\n','2e2\n'),
    repair.replace('200\n','-1\n'),repair.replace('200\n','-\n'),repair.replace('STATION','OFFSET'),
    repair.replace('STATION','UNKNOWN'),`PM:\n${repair}`,`${repair}\n${repair}`]){
    const view=model(text);assert.equal(view.reference,null);assert.equal(view.instructions,text);
  }
  for(const overrides of [{itemId:id(9)},{routeVersionId:id(9)},{segmentSetId:null},{assignmentId:null},{bindingId:null}]){
    assert.equal(model(repair,'NORMAL',overrides).reference,null);
  }
  assert.equal(model(measure,'NORMAL').reference,null);
  const unknown=model(repair.replace('STATION','UNKNOWN').replace('200\n','-\n').replace('220\n','-\n'));
  assert.equal(unknown.reference.frame,'UNKNOWN');
  assert.equal(compare(unknown,215),null);
});
test('Changed actor, task, assignment, version, binding, route, or missing offset disables comparison',()=>{
  for(const key of Object.keys(source)){
    assert.equal(compare(model(repair),215,crewChainagePin({...source,[key]:id(9)})),null,key);
  }
  assert.equal(compare(model(repair),215,crewChainagePin(source),id(9)),null);
  assert.equal(compare(model(repair),null),null);
});
test('Offline reads a validated snapshot and compares only its frozen, matching assessment',()=>{
  const snapshot={id:id(9),taskId:task,assignmentId:assignment,originalActorId:actor,taskVersion:source.taskVersion};
  const location={taskId:task,projectId:project,routeVersionId:route,segmentSetId:segmentSet,segments:[{id:id(1)}]};
  const facts={id:task,projectId:project,assignmentId:assignment,originalActorId:actor,roadSectionVersionId:route,
    segmentSetId:segmentSet,taskMode:'CONDITIONAL_FT',instructions:repair,location,
    repair:{itemId:item,bindingId:binding,taskId:task,assignmentId:assignment,crewId:actor}};
  const position={kind:'POSITION_CHECKLIST',checklist:'SEGMENT_MARKINGS_CONFIRMED',observedSegmentId:id(1),observedChainageMeters:225};
  const op={kind:'REPAIR_ASSESSMENT',snapshotId:snapshot.id,taskId:task,assignmentId:assignment,taskVersion:snapshot.taskVersion,
    originalActorId:actor,repair:{resourceId:item,assessment:{locationProof:position}}};
  const view=crewSnapshotChainage(snapshot,facts,project,task);
  const get=(o,f=facts)=>compareCrewChainage(view,crewSnapshotAssessmentPosition(snapshot,item,o),view.pin,crewSnapshotSegmentIds(f));
  assert.equal(view.instructions,'Đối chiếu trước khi sửa.');
  assert.equal(get(op).meters,5);
  assert.equal(get({...op,snapshotId:id(1)}),null);
  assert.equal(get(op,{...facts,location:{...location,routeVersionId:id(1)}}),null);
  assert.equal(crewSnapshotChainage({...snapshot,assignmentId:id(1)},facts,project,task).reference,null);
  assert.equal(crewSnapshotChainage(snapshot,{...facts,sourceKind:'FIELD_OBSERVATION'},project,task).reference,null);
});
