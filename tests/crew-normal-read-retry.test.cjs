const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),{randomUUID:id}=require('node:crypto');
function load(file,deps={},wait){
 const m={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {module:m,exports:m.exports,require:n=>deps[n]??{},setTimeout:wait});
 return m.exports;
}
function fixture(){
 const actor=id(),project=id(),taskId=id(),assignmentId=id(),snapshotId=id(),sourceDeviceId=id();
 const operations=['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].map(kind=>({
  kind,originId:id(),effectId:id(),taskId,assignmentId,snapshotId,sourceDeviceId,originalActorId:actor}));
 const items=operations.map(({kind,originId,effectId})=>({kind,originId,effectId,canonicalOriginId:id(),serverReceivedAt:new Date().toISOString(),durableAcknowledgment:true,state:'COMMITTED'}));
 const batch={batchId:id(),items,localQueueInstruction:'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS'};
 const pending={...items[2],state:'PENDING_DEPENDENCY',code:'not_processed',durableAcknowledgment:false,effectId:null,canonicalOriginId:null};
 const partial={...batch,items:[items[0],items[1],pending]};
 const record={identity:{actor},projectId:project,phase:'RECEIVED',path:'/projects/'+project+'/offline/sync',proof:{kind:'signed-field-batch',descriptors:operations},body:JSON.stringify({operations}),receipt:partial};
 const h={delays:[],reads:[],saves:[],active:true,read:()=>batch};
 const workflow=load('src/api/crewOfflineWorkflow.ts',{'./crewApi':{isCrewResourceId:x=>!!x}});
 const api=load('src/offline/crewSignedSync.ts',{
  '../api/crewSafetyWorkflow':{crewReadGuard(){if(!h.active)throw Error('session changed')}},
  '../api/crewOfflineWorkflow':{validateBatch:workflow.validateBatch,offlineProjectPath:p=>'/projects/'+p+'/offline',
   readOfflineResource:async(_i,_p,k,v)=>{h.reads.push(k);return k==='batches'?h.read():h.origin?.(v)??items.find(i=>i.originId===v)}},
  '../api/crewOfflineJournal':{openOfflineJournal:async()=>({checkpoint:async(r,[i])=>{h.saves.push(i.originId);return r},transition:async(r,phase)=>({...r,phase})})}
 },(fn,ms)=>{h.delays.push(ms);h.onWait?.();fn()});
 return Object.assign(h,{record,batch,partial,run:()=>api.reconcileSignedBatch(record)});
}
test('NORMAL waits for delayed batch then verifies each origin without resending',async()=>{
 const h=fixture();h.read=()=>h.delays.length?h.batch:h.partial;
 assert.equal((await h.run()).phase,'RECONCILED');assert.deepEqual(h.reads,['batches','batches','origins','origins','origins']);assert.equal(h.saves.length,3);
});
test('NORMAL transient origin failure resumes only that GET',async()=>{
 const h=fixture();h.origin=v=>{if(v===h.batch.items[1].originId&&!h.delays.length)throw Object.assign(Error(),{response:{status:408}})};
 assert.equal((await h.run()).phase,'RECONCILED');assert.equal(h.saves.length,3);assert.equal(h.reads.length,5);
});
test('NORMAL limits pending reads and keeps incomplete receipt',async()=>{
 const h=fixture();h.read=()=>h.partial;assert.equal((await h.run()).phase,'RECEIVED');assert.equal(h.delays.length,2);assert.equal(h.saves.length,2);
});
test('NORMAL stops on changed session before another GET',async()=>{
 const h=fixture();h.read=()=>h.partial;h.onWait=()=>{h.active=false};await assert.rejects(h.run(),/session changed/);assert.equal(h.reads.length,1);
});
test('NORMAL does not retry mismatches, denied access or exhausted transport retries',async()=>{
 for(const e of [{response:{status:403}},{response:{status:503,data:{retryable:false}}},{code:'ERR_NETWORK',config:{__transportRetries:2}}]){
  const h=fixture();h.read=()=>{throw e};await assert.rejects(h.run());assert.equal(h.delays.length,0);
 }
 const h=fixture();h.read=()=>({...h.partial,batchId:id()});await assert.rejects(h.run(),/mismatch/);assert.equal(h.delays.length,0);
});
