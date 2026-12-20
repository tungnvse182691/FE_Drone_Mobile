const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('src/components/crew/CrewOfflineEvidence.tsx','utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
function harness(after=false){
  let current=true,snapshot='s',assignment='a',stored={measurements:[],captures:[]},writes=0,during=()=>{};
  if(after)Object.assign(stored,{repairClaim:{assignmentId:'a',finishAt:'2026-01-01T00:00:00Z'},offlineRepair:{snapshotId:'s',operations:[{kind:'REPAIR_EXECUTION_FINISH'}]}});
  const props={identity:{actor:'u',environment:'e',scope:'login'},projectId:'p',taskId:'t',snapshotId:'s',close(){}};
  const runtime={uuid:()=> 'm',write:async d=>{writes++;stored=structuredClone(d);}};
  const deps={
    '../../offline/upload-queue':{sameQueueIdentity:()=>current},
    '../../api/crewOfflineField':{readOfflineCrewTask:async()=>({snapshot:{id:snapshot,assignmentId:assignment},facts:{},
      assertCurrent(){if(!current)throw Error('session');}})},
    '../../api/crewOfflineEditorStorage':{readValidatedCrewEditorTask:async()=>({detail:{assignmentId:assignment,status:'InProgress'},etag:'v'})},
    '../../api/crewFieldDraft':{openFieldRuntime:async()=>runtime,loadFieldDraft:async()=>structuredClone(stored),
      measurementTemplate:()=>({type:'length'}),validateFieldMeasurements(){},
      async captureFieldPhoto(ctx,uri,purpose,media,coords,camera,after,time,local,rt){
        assert.equal(ctx.taskId,'t');assert.equal(local.data.assignmentId,'a');assert.equal(camera,true);
        assert.equal(after,purpose==='AFTER');
        const next=structuredClone(stored);next.captures.push({uri,purpose});during();await rt.write(next);return next;
      }},
    '../../utils/crew-field-presentation':{fieldMeasurementTitle:()=> 'Đo'},
    '../../design-tokens':{spacing:{},warmTypography:{}},
  };
  async function mount(){
    let i,tree;const slots=[];
    deps.react={createElement:(type,p,...children)=>({type,p:p||{},children}),
      useState(v){const n=i++;if(!(n in slots))slots[n]=v;return [slots[n],x=>slots[n]=x];},
      useRef(current){return slots[i++]??={current};},useEffect(fn,keys){const n=i++;if(!slots[n]||keys.some((v,j)=>v!==slots[n][j])){slots[n]=keys;fn();}}};
    deps['./useAfterCapture']={};
    new Function('exports','require',ts.transpileModule(fs.readFileSync('src/components/crew/useAfterCapture.ts','utf8'),
      {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(deps['./useAfterCapture'],()=>deps.react);
    const module={exports:{}};
    vm.runInNewContext(code,{module,exports:module.exports,require:n=>deps[n]??new Proxy({},{get:(_,k)=>k})});
    const render=()=>{i=0;tree=module.exports.CrewOfflineEvidence(props);};
    const flush=async()=>{await new Promise(r=>setImmediate(r));render();};
    const walk=n=>n&&typeof n==='object'?[n,...n.children.flatMap(walk)]:[];
    const find=fn=>walk(tree).find(fn)?.p;
    const photo=()=>find(n=>n.p.title?.startsWith('Chụp ảnh'));
    render();await flush();
    return {photo,confirm(){find(n=>n.p.title?.startsWith('Tôi xác nhận')).onPress();render();},
      async camera(){photo().onPress();render();const shutter=find(n=>n.p.onCapture);
      if(!shutter)return null;
      return async(time='2026-01-02T00:00:00Z')=>{shutter.onCapture({uri:'file:///photo'},{capturedAt:time,coordinates:null});await flush();};},
      async save(){for(const n of walk(tree).filter(n=>n.p.onChangeText))n.p.onChangeText('2');
        render();find(n=>n.p.title==='Lưu trên thiết bị').onPress();await flush();}};
  }
  return {mount,get stored(){return stored;},get writes(){return writes;},switchSession(){current=false;},
    replace(){snapshot='other';},reassign(){assignment='other';},during(fn){during=fn;}};
}
for(const action of ['ok','switchSession','replace','reassign','early'])test('offline AFTER explicit one-shot confirmation '+action,async()=>{
  const h=harness(true),ui=await h.mount();assert.equal(ui.photo().disabled,true);assert.equal(await ui.camera(),null);
  ui.confirm();const shoot=await ui.camera();assert.ok(shoot);
  if(h[action])h[action]();await shoot(action==='early'?'2025-01-01T00:00:00Z':undefined);
  await shoot();assert.equal(h.writes,action==='ok'?1:0);assert.equal(ui.photo().disabled,true);
  if(action==='ok')assert.equal((await h.mount()).photo().disabled,true);
});
test('offline camera and measurement persist and reopen within the signed snapshot',async()=>{
  const h=harness(),ui=await h.mount();await (await ui.camera())();await ui.save();
  assert.equal(h.stored.measurements[0].value,2);assert.equal(h.stored.captures[0].purpose,'MEASUREMENT');
  assert.equal((await h.mount()).photo().title,'Chụp ảnh (1/5)');assert.equal(h.writes,2);
  h.replace();assert.equal((await h.mount()).photo(),undefined);
});
for(const action of ['replace','switchSession','reassign'])for(const late of [false,true])
  test('offline camera blocks '+action+(late?' during persistence':' before shutter'),async()=>{
    const h=harness(),shoot=await (await h.mount()).camera();
    if(late)h.during(h[action]);else h[action]();
    await shoot();assert.equal(h.writes,0);assert.equal(h.stored.captures.length,0);
  });
