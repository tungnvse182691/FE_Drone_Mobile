const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,deferred}=require('./helpers/roadfe-screen.cjs');

function fixture() {
 const drafts=[],ledger=[];
 const h=harness({modules:{'../offline/database':{
  openDatabase:()=>({getAllAsync:async(_,partition)=>ledger.filter(r=>r.partition_id===partition)}),initDatabase:async()=>{},
  getDraftsByKind:async()=>drafts,
 }}});h.login();
 const context=h.load('src/store/uploads.ts').reporterContext();
 const primary={id:'primary',fileId:'file-p',fileVersion:'v-p',supplementId:null,location:{latitude:10,longitude:106,accuracyMeters:5},locationSource:'CAPTURE'};
 const secondary={id:'secondary',fileId:'file-s',fileVersion:'v-s',supplementId:null,location:null,locationSource:'UNKNOWN'};
 const draft={id:'draft',retired:true,resultReportId:'report',ownerId:context.ownerId,provenance:{environment:context.environment,session:context.storageSession},
  photos:[{itemId:'item-p',captureRole:'PRIMARY'},{itemId:'item-s',captureRole:'SECONDARY'}],
  request:{evidence:[{fileId:'file-p',fileVersion:'v-p'},{fileId:'file-s',fileVersion:'v-s'}]}};
 drafts.push({id:`reporter-history-v1:${context.partition}:draft`,payload:draft});
 ledger.push({id:'item-p',partition_id:context.partition,file_id:'file-p',verified_version:'v-p'},
  {id:'item-s',partition_id:context.partition,file_id:'file-s',verified_version:'v-s'});
 return {h,drafts,ledger,draft,primary,secondary,resolve:()=>h.load('src/store/reporterEvidence.ts').resolveReporterEvidence};
}

test('server order cannot turn a secondary photo into the primary; metadata stays on its file',async()=>{
 const f=fixture(),input={id:'report',evidence:[f.secondary,f.primary]};
 const result=await f.resolve()(input);
 assert.deepEqual(result.map(e=>[e.fileId,e.captureRole]),[['file-p','PRIMARY'],['file-s','SECONDARY']]);
 assert.deepEqual(result[0].location,f.primary.location);assert.equal(result[1].location,null);
 assert.deepEqual(input.evidence,[f.secondary,f.primary],'never mutate the HTTP response or saved request');
});
test('roles survive restart and a new login of the same owner without borrowing GPS',async()=>{
 const f=fixture();f.primary.location=null;f.primary.locationSource='UNKNOWN';
 f.h.changeAuth({...f.h.getAuth(),token:f.h.jwt(f.draft.ownerId,'new-session')});
 const result=await f.resolve()({id:'report',evidence:[f.secondary,f.primary]});
 assert.equal(result[0].captureRole,'PRIMARY');assert.equal(result[0].location,null);
});
test('only a verified plaintext original with matching draft and upload lineage is offered for playback',async()=>{
 const f=fixture();
 const original={uri:'file:///private/original.jpg',fileName:'original.jpg',mediaType:'image/jpeg',sizeBytes:20,checksumSha256:'a'.repeat(64)};
 Object.assign(f.draft.photos[0],original,{storagePolicy:'REPORTER_PRIVATE_PLAINTEXT_V1'});
 Object.assign(f.ledger[0],{uri_local:original.uri,file_name:original.fileName,media_type:original.mediaType,size_bytes:original.sizeBytes,
   checksum_sha256:original.checksumSha256,media_state:'VERIFIED',media_vault:'"REPORTER_PRIVATE_PLAINTEXT_V1"'});
 const resolve=()=>f.resolve()({id:'report',evidence:[f.primary]});
 assert.deepEqual((await resolve())[0].localPreview,original);
 f.ledger[0].media_vault='{}';
 assert.equal((await resolve())[0].localPreview,undefined);
 f.ledger[0].media_vault='"REPORTER_PRIVATE_PLAINTEXT_V1"';f.ledger[0].checksum_sha256='b'.repeat(64);
 assert.equal((await resolve())[0].localPreview,undefined);
});
for(const gap of ['owner','environment','unretired','version','item','report','conflict'])test('unproven local binding stays neutral: '+gap,async()=>{
 const f=fixture();
 if(gap==='owner')f.draft.ownerId='someone-else';
 if(gap==='environment')f.draft.provenance.environment='elsewhere';
 if(gap==='unretired')f.draft.retired=false;
 if(gap==='version')f.ledger[0].verified_version='wrong';
 if(gap==='item')f.draft.photos[0].itemId='unknown';
 if(gap==='report')f.draft.resultReportId='elsewhere';
 if(gap==='conflict')f.draft.photos.push({itemId:'item-p',captureRole:'SECONDARY'});
 const result=await f.resolve()({id:'report',evidence:[f.secondary,f.primary]});
 assert.equal(result.find(e=>e.id==='primary').captureRole,undefined);
});
test('original and supplement roles resolve within their own batch',async()=>{
 const f=fixture();f.draft.targetReportId='report';f.primary.supplementId='s1';f.secondary.supplementId='s1';
 const original={...f.primary,id:'original',fileId:'older',supplementId:null};
 const result=await f.resolve()({id:'report',evidence:[original,f.secondary,f.primary]});
 assert.equal(result[0].captureRole,undefined);assert.equal(result[1].captureRole,'PRIMARY');assert.equal(result[2].captureRole,'SECONDARY');
});

for(const supplement of [false,true])for(const first of [0,1])test(`submission binds GPS by itemId with photo ${first+1} finishing first; supplement=${supplement}`,async()=>{
 const {cameraDraftFixture}=require('./helpers/reporter-capture-fixture.cjs');
 const h=harness();h.login();
 const uploads=h.load('src/store/uploads.ts'),store=h.load('src/store/reporter.ts').useReporterStore;
 const gates=[deferred(),deferred()],begun=[];
 const queue=uploads.useUploadsStore;
 queue.getState().advanceItem=async id=>{
  const index=queue.getState().items.findIndex(item=>item.id===id);begun.push(index);await gates[index].promise;
  queue.setState({items:queue.getState().items.map(item=>item.id===id?{...item,mediaState:'VERIFIED',fileId:`file-${index}`,verifiedVersion:`v-${index}`}:item)});
 };
 const input=cameraDraftFixture({description:'QA own photo metadata',coords:{latitude:10,longitude:106,accuracyMeters:5},
  photos:[0,1].map(i=>({uri:`file://photo-${i}.jpg`,fileName:`photo-${i}.jpg`,mediaType:'image/jpeg',capturedAt:`2026-11-30T01:00:0${i}Z`})),
  submitRequested:true,...(supplement?{targetReportId:'report',ifMatch:'"v1"'}:{})});
 await store.getState().savePendingDraft(input);
 h.api.getOwnReportReal=async()=>({report:{id:'report',supplements:[{id:'supp',description:input.description}],evidence:[1,0].map(i=>({id:'e'+i,supplementId:supplement?'supp':null,fileId:'file-'+i,fileVersion:'v-'+i}))}});
 const pending=store.getState().submitPendingDraft();
 for(let i=0;i<30&&begun.length<2;i++)await new Promise(r=>setImmediate(r));
 assert.equal(begun.length,2);gates[first].resolve();await new Promise(r=>setImmediate(r));gates[1-first].resolve();
 assert.equal(await pending,'report');
 const sent=h.calls.find(c=>c[0]===(supplement?'supplement':'report'))[1].evidence;
 assert.deepEqual(sent.map(e=>e.fileId),['file-0','file-1']);
 assert.equal(sent[0].location.latitude,10);assert.equal(sent[0].locationSource,'CAPTURE');
 assert.equal(sent[1].location,undefined);assert.equal(sent[1].locationSource,'UNKNOWN');
});
