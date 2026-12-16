const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
function api(){const calls=[],m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneApi.ts','utf8'),{compilerOptions:{module:1,esModuleInterop:true}}).outputText,{module:m,exports:m.exports,require:n=>n==='./client'?{apiClient:{get:async(...a)=>{calls.push(a);return {data:{items:[],nextCursor:null}};}}}:n==='axios'?require('axios'):{}});return {a:m.exports,calls};}
function pages(read,initialQuery={}){let query={...initialQuery},key='actor-A';const resources=[],capture=()=>{const k=key;return()=>key===k;};const s=screen('src/hooks/useOperatorTaskPages.ts',{exportName:'useOperatorTaskPages',props:query,modules:{'./useOperatorReadScope':{useOperatorReadScope:()=>({key,capture})},'../api/droneApi':{listOperatorSurveyTasksReal:read},'../api/operatorOfflineCache':{readOperatorSnapshot:async(k,f)=>{resources.push(k);return {...await f(),cachedAt:null};},operatorCachedNotice:()=>null}}});s.render();return {s,resources,state:()=>s.nodes()[0],query:q=>{Object.keys(query).forEach(k=>delete query[k]);Object.assign(query,q);s.render();}};}
const row=n=>({id:String(n),status:'SUBMITTED'});
test('switching from B6 loads the first Survey V2 page without changing filters', async () => {
  const calls = [];
  const f = pages(async (cursor, limit, query) => {
    calls.push({ cursor, status: query.status, statusGroup: query.statusGroup });
    return { items: [row(1)], nextCursor: null };
  }, { enabled: false });
  await f.s.flush();
  assert.equal(calls.length, 0);

  f.query({ enabled: true });
  await f.s.flush();
  assert.deepEqual(calls, [{ cursor: null, status: undefined, statusGroup: undefined }]);
  assert.equal(f.state().tasks[0].id, '1');
  f.s.unmount();
});
test('FE2 API sends AND query and rejects invalid wire filters',async()=>{const h=api();await h.a.listOperatorSurveyTasksReal('opaque',20,{statusGroup:'SUBMITTED',status:'SUBMITTED',search:'Project'});assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1].params)),{limit:20,statusGroup:'SUBMITTED',status:'SUBMITTED',search:'Project',cursor:'opaque'});for(const q of [{status:'NewAssigned'},{search:'x'.repeat(101)},{statusGroup:'BAD'}])await assert.rejects(h.a.listOperatorSurveyTasksReal(null,50,q));});
test('FE2 query switch discards late pages and isolates cache; default key stays Home compatible',async()=>{const d=deferred(),calls=[],f=pages(async(c,l,q)=>{calls.push([c,l,q]);if(c)return d.promise;return {items:[row(q.search==='B'?2:1)],nextCursor:'opaque'};});await f.s.flush();assert.equal(f.resources[0],'tasks:');const old=f.state().loadMore();f.query({search:'B',statusGroup:'SUBMITTED'});assert.equal(f.state().tasks.length,0);await f.s.flush();assert.equal(f.state().tasks[0].id,'2');d.resolve({items:[row(99)],nextCursor:null});await old;await f.s.flush();assert.equal(f.state().tasks.length,1);assert.notEqual(f.resources.at(-1),'tasks:');assert.equal(calls.at(-1)[0],null);f.s.unmount();});
test('FE2 invalid cursor clears rows and next refresh begins page one',async()=>{const calls=[],f=pages(async c=>{calls.push(c);if(c)throw {response:{status:400}};return {items:[row(1)],nextCursor:'old'};});await f.s.flush();await f.state().loadMore();await f.s.flush();assert.equal(f.state().tasks.length,0);assert.equal(f.state().nextCursor,null);await f.state().refresh();await f.s.flush();assert.deepEqual(calls,[null,'old',null]);f.s.unmount();});

test('FE2 pagination dedupes taskId while preserving child identity/status and nullable supplement link',async()=>{
 const parent={id:'parent',status:'SUPPLEMENT_REQUIRED',parentTaskId:null,supplementTaskId:null,projectName:'Real project',dueAt:null};
 const child={id:'child',status:'NEW_ASSIGNED',parentTaskId:'parent',supplementTaskId:null,projectName:'Real project',dueAt:'2026-11-25T00:00:00Z'};
 const f=pages(async c=>({items:c?[parent,child]:[parent],nextCursor:c?null:'page2'}));
 await f.s.flush();await f.state().loadMore();await f.s.flush();
 assert.equal(f.state().tasks.length,2);assert.equal(f.state().tasks[0].status,'SUPPLEMENT_REQUIRED');
 assert.equal(f.state().tasks[1].id,'child');assert.equal(f.state().tasks[1].parentTaskId,'parent');assert.equal(f.state().tasks[1].status,'NEW_ASSIGNED');
 assert.equal(f.state().tasks[0].supplementTaskId,null);f.s.unmount();
});
