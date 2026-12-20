const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const fs=require('node:fs');
const api={};
new Function('exports','require',ts.transpileModule(fs.readFileSync('src/api/crewOfflineJournal.ts','utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(api,()=>({}));
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const descriptor={originId:id(2),effectId:id(3),kind:'CREW_TASK_CAPTURE'};
const verified={...descriptor,canonicalOriginId:id(2),serverBatchId:id(4),state:'COMMITTED',serverReceivedAt:'2026-12-20T01:00:00Z'};
const record={schema:1,id:id(1),phase:'RECONCILED',identity:{actor:id(5),role:'REPAIR_CREW',scope:'s',environment:'https://fixture.invalid'},
 projectId:id(6),key:'capture',path:`/projects/${id(6)}/offline/sync`,body:'{}',receipt:{batchId:id(4)},
 proof:{kind:'signed-crew-capture-v3-batch',descriptors:[descriptor]},verifiedItems:[verified]};
const decode=patch=>api.decodeOfflineJournalRecord(JSON.stringify({...record,...patch}));
test('Legacy capture V3 can be read without enabling capture replay',()=>{
 assert.deepEqual(decode({}).verifiedItems,[verified]);
 for(const change of [{originId:id(9)},{effectId:id(10)},{serverBatchId:null},{serverBatchId:id(7)},{kind:'FIELD_ACCEPT'}])
  assert.throws(()=>decode({verifiedItems:[{...verified,...change}]}),/offline_checkpoint_invalid/);
 assert.throws(()=>decode({proof:{kind:'signed-field-batch'}}),/offline_checkpoint_invalid/);
});
test('Terminal capture cannot be acknowledged or attached to a different batch',()=>{
 const terminal={...verified,state:'CONFLICT',code:null};
 assert.deepEqual(decode({verifiedItems:[],terminalItems:[terminal]}).terminalItems,[terminal]);
 assert.throws(()=>decode({terminalItems:[terminal]}),/offline_terminal_checkpoint_invalid/);
 assert.throws(()=>decode({verifiedItems:[],terminalItems:[{...terminal,serverBatchId:id(7)}]}),/offline_terminal_checkpoint_invalid/);
});
