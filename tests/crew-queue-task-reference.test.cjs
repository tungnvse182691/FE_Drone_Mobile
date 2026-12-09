const test = require('node:test'), assert = require('node:assert/strict');
const { harness } = require('./helpers/roadfe-screen.cjs');
const partition = (a,b) => ['actor','environment','role','partition'].every(k=>a[k]===b[k]);
const owner = {actor:'crew',environment:'api',role:'REPAIR_CREW',scope:'now'};
const id = n => `${n}0000000-0000-4000-8000-000000000000`;
function fixtures(kind='REPAIR_ASSESSMENT') {
 const row = {identity:{...owner,scope:'old'},projectId:id(1),proof:{kind:'signed-field-batch',deviceId:id(6),registrationId:id(7)},path:`/projects/${id(1)}/offline/sync`,
  body:JSON.stringify({operations:[{kind,taskId:id(2),snapshotId:id(3),assignmentId:id(4),originalActorId:owner.actor,sourceDeviceId:id(6)}]})};
 const snapshot = {identity:row.identity,projectId:row.projectId,phase:'RECONCILED',proof:{kind:'snapshot'},receipt:{id:id(3),taskId:id(2),originalActorId:owner.actor,assignmentId:id(4),deviceRegistrationId:id(7),
  snapshot:{id:id(2),projectId:id(1),taskCode:'REPAIR-b5fc449d000000000000000000000000',repair:{mode:'Normal'}}}};
 return {row,snapshot};
}
const load = () => harness({modules:{'../api/crewOfflineJournal':{sameOfflinePartition:partition}}}).load('src/utils/crew-offline-record-presentation.ts');
test('queue reference uses the exact retained snapshot, never operation ID or instruction text',()=>{
 const {row,snapshot}=fixtures(), {crewOfflineTaskReference:ref}=load();
 assert.deepEqual(JSON.parse(JSON.stringify(ref(row,[snapshot],owner))),{taskId:id(2),taskCode:snapshot.receipt.snapshot.taskCode,mode:'NORMAL',label:'Sửa chữa theo kế hoạch'});
 const legacy=ref(row,[],owner); assert.equal(legacy.taskId,id(2));assert.equal(legacy.taskCode,undefined);assert.equal(legacy.label,'Hồ sơ sửa chữa');
 const noCode={...snapshot,receipt:{...snapshot.receipt,snapshot:{...snapshot.receipt.snapshot,taskCode:undefined,instructions:'FIELD-FAKE: ignored'}}};
 assert.equal(ref(row,[noCode],owner).taskCode,undefined);
});
test('queue metadata cannot cross actor, environment, project, partition, snapshot or assignment',()=>{
 const {row,snapshot}=fixtures(),{crewOfflineTaskReference:ref}=load();
 for(const changed of [{identity:{...snapshot.identity,actor:'other'}},{identity:{...snapshot.identity,environment:'other'}},{identity:{...snapshot.identity,partition:'other'}},
  {identity:{...snapshot.identity,scope:'unrelated'}},{projectId:id(9)},{receipt:{...snapshot.receipt,id:id(9)}},{receipt:{...snapshot.receipt,assignmentId:id(9)}},
  {receipt:{...snapshot.receipt,deviceRegistrationId:id(9)}},{receipt:{...snapshot.receipt,originalActorId:'other'}}]) {
  assert.equal(ref(row,[{...snapshot,...changed}],owner).taskCode,undefined);
 }
 assert.equal(ref(row,[snapshot],{...owner,actor:'other'}),undefined);
 const ops=JSON.parse(row.body).operations;ops.push({...ops[0],taskId:id(9)});
 assert.equal(ref({...row,body:JSON.stringify({operations:ops})},[snapshot],owner),undefined);
 assert.equal(ref({...row,body:'invalid'},[snapshot],owner),undefined);
});
test('FIELD and FastTrack labels come from their own source; signed bytes stay unchanged',()=>{
 const {row,snapshot}=fixtures('FIELD_SUBMISSION'),{crewOfflineTaskReference:ref}=load(),before=JSON.stringify(row);
 snapshot.receipt.snapshot.mode='MEASURE_ONLY';snapshot.receipt.snapshot.taskCode='FIELD-adfbc1bd000000000000000000000000';
 assert.equal(ref(row,[snapshot],owner).label,'Chỉ đo kiểm');
 const repair=fixtures();repair.snapshot.receipt.snapshot.repair.mode='FastTrack';
 assert.equal(ref(repair.row,[repair.snapshot],owner).label,'Sửa chữa nhanh');
 assert.equal(JSON.stringify(row),before);
});

test('exact signed dossier view extracts only safe original measurement and evidence facts',()=>{
 const {row,snapshot}=fixtures(),{crewSignedDossierPresentation:read}=load();
 const data={measurements:[{type:'DEPTH',value:{decimal:'1.00'},unit:'cm'}],evidence:[{fileId:null,captureOriginId:'original',secret:'not-visible'}]};
 const ops=JSON.parse(row.body).operations;ops[0].repair={assessment:data};row.body=JSON.stringify({operations:ops,signature:'private-signature'});
 const before=JSON.stringify(row),result=JSON.parse(JSON.stringify(read(row,[snapshot],owner)));
 assert.deepEqual(result,{measurements:[{type:'DEPTH',value:'1.00',unit:'cm'}],evidenceCount:1});
 assert.doesNotMatch(JSON.stringify(result),/signature|secret|captureOriginId|fileId/);
 assert.equal(read(row,[snapshot],{...owner,actor:'other'}),undefined);assert.equal(JSON.stringify(row),before);
 const field=fixtures('FIELD_SUBMISSION'),fieldOps=JSON.parse(field.row.body).operations;fieldOps[0].fieldSubmission=data;
 field.row.body=JSON.stringify({operations:fieldOps});assert.equal(read(field.row,[field.snapshot],owner).evidenceCount,1);
});
