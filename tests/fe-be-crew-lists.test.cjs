const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {QueryClient,InfiniteQueryObserver}=require('@tanstack/react-query');
const actor='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',assignment='44444444-4444-4444-8444-444444444444';
const wire=(extra={})=>({id,projectId:project,crewId:actor,assignmentId:assignment,assignmentStatus:'ACTIVE',acceptanceOutcome:'UNKNOWN',isHistory:false,mode:'NORMAL',status:'NEWASSIGNED',version:'AAAAAAAAB9E=',defectIds:[id],taskCode:'FIELD-001',dueAt:'2026-12-01T00:00:00Z',...extra});
function harness(PromiseImpl=Promise){const calls=[];let respond=async()=>({data:{items:[wire()],nextCursor:null,asOf:'2026-11-22T00:00:00Z'}});const module={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewApi.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2016,esModuleInterop:true}}).outputText,{module,exports:module.exports,Promise:PromiseImpl,require:n=>n==='./client'?{apiClient:{get:async(...a)=>{calls.push(a);return respond(...a);}}}:n==='axios'?require('axios'):{}});
 return {api:module.exports,calls,respond:f=>respond=f};}
test('API-037 keeps its result and error with the React Native Promise polyfill and no trace', async () => {
  const ReactNativePromise = require('promise/setimmediate/es6-extensions');
  require('promise/setimmediate/finally');
  const h = harness(ReactNativePromise);
  const context = { actorId: actor, assertCurrent() {} };
  const input = { pageParam: null, signal: new AbortController().signal };
  const inbox = h.api.crewInboxOptions('crew-session', context);
  assert.equal((await inbox.queryFn(input)).items[0].assignmentId, assignment);

  const failure = new Error('API-037 fixture failure');
  h.respond(async () => { throw failure; });
  await assert.rejects(inbox.queryFn(input), error => error === failure);

  const spans = [];
  const traced = h.api.crewInboxOptions('crew-session', context, {}, {
    begin(stage) {
      spans.push(stage);
      return () => spans.push('finished');
    },
  });
  await assert.rejects(traced.queryFn(input), error => error === failure);
  assert.deepEqual(spans, ['API-037', 'finished']);
});
test('FE1 AND filters, nullable mode and summary only: no API080 N+1',async()=>{const h=harness();h.respond(async()=>({data:{items:[wire({mode:null,status:null})],nextCursor:null,asOf:'now'}}));
 const o=h.api.crewInboxOptions('actor-session',{actorId:actor,assertCurrent(){}},{mode:'NORMAL',statusGroup:'INCOMPLETE',status:'NEWASSIGNED',acceptance:'PENDING',search:'FIELD',limit:20});
 const p=await o.queryFn({pageParam:null,signal:new AbortController().signal});assert.equal(h.calls.length,1);assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1].params)),{limit:20,mode:'NORMAL',statusGroup:'INCOMPLETE',status:'NEWASSIGNED',acceptance:'PENDING',search:'FIELD'});
 const t=h.api.crewTaskFromWire(p.items[0]);assert.equal(t.task_mode,'UNKNOWN');assert.equal(t.wo_code,'FIELD-001');assert.equal(t.due_label,wire().dueAt);assert.equal(t.detail,undefined);assert.equal(t.acceptanceOutcome,'UNKNOWN');
});
test('FE1 rejected query clears current filters, keeps search and cannot open current detail',async()=>{const h=harness();const history=wire({isHistory:true,assignmentStatus:'REJECTED',acceptanceOutcome:'REJECTED',mode:null,status:null,policyVersionId:null,version:'',defectIds:[],dueAt:null});
 h.respond(async()=>({data:{items:[history],nextCursor:null,asOf:'now'}}));const o=h.api.crewInboxOptions('s',{actorId:actor,assertCurrent(){}},{acceptance:'REJECTED',mode:'NORMAL',status:'COMPLETED',statusGroup:'COMPLETED',search:'FIELD'});
 const p=await o.queryFn({pageParam:null,signal:new AbortController().signal});const params=h.calls[0][1].params;for(const k of ['mode','status','statusGroup'])assert.equal(params[k],undefined);assert.equal(params.search,'FIELD');
 const t=h.api.crewTaskFromWire(p.items[0]);assert.equal(h.api.crewAssignmentCanOpen(t),false);assert.ok(h.api.crewTaskActionBlock(t));assert.equal(h.calls.length,1);
});
test('FE1 current identity/version and history identity fail closed',async()=>{for(const extra of [{assignmentId:null},{version:''},{crewId:project},{isHistory:true,version:'',assignmentStatus:'ACTIVE'},{isHistory:true,version:'',assignmentStatus:'REJECTED',acceptanceOutcome:'ACCEPTED'}]){const h=harness();h.respond(async()=>({data:{items:[wire(extra)],nextCursor:null,asOf:'now'}}));await assert.rejects(h.api.crewInboxOptions('s',{actorId:actor,assertCurrent(){}}).queryFn({pageParam:null,signal:new AbortController().signal}));}});
test('FE1 assignment dedupe preserves reassignments and rejects history even if it has a version',()=>{const h=harness();const a=h.api.crewTaskFromWire(wire()),b=h.api.crewTaskFromWire(wire({assignmentId:project,isHistory:true,assignmentStatus:'REJECTED',acceptanceOutcome:'REJECTED',version:'',mode:null,status:null,dueAt:null,defectIds:[]}));assert.equal(h.api.crewAssignmentCanOpen(a),true);assert.equal(h.api.crewAssignmentCanOpen({...b,version:'x'}),false);const list=h.api.collectCrewAssignments([{items:[wire(),wire({assignmentId:project,isHistory:true,assignmentStatus:'REJECTED',acceptanceOutcome:'REJECTED',version:'',mode:null,status:null,dueAt:null,defectIds:[]})]},{items:[wire()]}],actor);assert.equal(list.length,2);});
test('FE1 query key resets pages, binds every filter and rejects stale session response',async()=>{const h=harness();let current=true,finish;h.respond(()=>new Promise(r=>finish=r));const opts=h.api.crewInboxOptions('s',{actorId:actor,assertCurrent(){if(!current)throw Error('session_changed');}},{search:'A'});const pending=opts.queryFn({pageParam:null,signal:new AbortController().signal});current=false;finish({data:{items:[wire()],nextCursor:null,asOf:'now'}});await assert.rejects(pending,/session_changed/);
 assert.notDeepEqual(opts.queryKey,h.api.crewInboxOptions('s',undefined,{search:'B'}).queryKey);for(const filter of [{mode:'NORMAL'},{status:'ACCEPTED'},{statusGroup:'OTHER'},{acceptance:'ACCEPTED'},{limit:20}])assert.notDeepEqual(h.api.crewInboxOptions('s').queryKey,h.api.crewInboxOptions('s',undefined,filter).queryKey);
});
test('FE1 invalid query never sends HTTP',async()=>{const h=harness();for(const f of [{search:'x'.repeat(101)},{status:'NewAssigned'},{limit:101}])await assert.rejects(h.api.listCrewInspectionTasksReal(null,50,undefined,f));assert.equal(h.calls.length,0);});
test('FE1 invalid cursor recovery resets the exact query to first page',async()=>{
 const h=harness();let invalid=false;h.respond(async(_,{params})=>{if(invalid&&params.cursor)throw {response:{status:400}};return {data:{items:[wire()],nextCursor:params.cursor?null:'opaque',asOf:'now'}};});
 const c=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}}),opts=h.api.crewInboxOptions('s');const o=new InfiniteQueryObserver(c,opts),off=o.subscribe(()=>{});
 await o.refetch();await o.fetchNextPage();invalid=true;await o.refetch();assert.equal(o.getCurrentResult().isError,true);
 await c.resetQueries({queryKey:opts.queryKey,exact:true});assert.equal(o.getCurrentResult().data.pages.length,1);assert.equal(h.calls.at(-1)[1].params.cursor,undefined);off();c.clear();
});
test('FE1 real Query observer resets cursor on filter switch; inbox-prefix invalidation refreshes filters',async()=>{const h=harness();h.respond(async(_,{params})=>({data:{items:[wire()],nextCursor:params.cursor?null:'opaque',asOf:'now'}}));const c=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});const o=new InfiniteQueryObserver(c,h.api.crewInboxOptions('s',undefined,{search:'FIELD-A'}));const off=o.subscribe(()=>{});await o.refetch();await o.fetchNextPage();assert.equal(o.getCurrentResult().data.pages.length,2);o.setOptions(h.api.crewInboxOptions('s',undefined,{search:'FIELD-B'}));await o.refetch();assert.equal(o.getCurrentResult().data.pages.length,1);assert.equal(h.calls.at(-1)[1].params.cursor,undefined);const n=h.calls.length;await c.invalidateQueries({queryKey:['crew-inbox']});assert.ok(h.calls.length>n);off();c.clear();});
