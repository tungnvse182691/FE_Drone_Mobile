
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const sandbox = { require };
vm.runInNewContext(fs.readFileSync('tests/t06a.test.cjs','utf8').split("test('T06A NORMAL")[0] +
  ';globalThis.helpers={load,api,detail,actor}',sandbox);
const { load, api, detail, actor } = sandbox.helpers;
const a = api();
const bound = load('src/api/crewBoundRepair.ts', { './crewApi': a });
function mount(task, last, draft = { measurements: [], captures: [] }, fail = false) {
  const slots = [], calls = [], reads=[], routes=[];
  let index, tree, changed = false;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(x) { const n = index++; if (!(n in slots)) slots[n] = x;
      return [slots[n], v => { slots[n] = typeof v === 'function' ? v(slots[n]) : v; }]; },
    useRef(current) { return slots[index++] ??= { current }; },
    useCallback: fn => fn,
    useEffect(fn, keys) { const n = index++; if (slots[n] !== JSON.stringify(keys)) { slots[n] = JSON.stringify(keys); fn(); } },
  };
  const ui = load('src/components/crew/CrewBoundRepair.tsx', {
    react, './useAfterCapture':load('src/components/crew/useAfterCapture.ts',{react}),
    'expo-router':{useRouter:()=>({push:r=>routes.push(r)})},'../ViewFinder':{ViewFinder:'ViewFinder'},
    '../../utils/crew-field-presentation':{fieldMeasurementTitle:()=> 'Đo'}, 'react-native': { Text:'Text' }, '../Button':{ Button:'Button' },
    '../../design-tokens': { spacing:{},warmTypography:{} }, '../../api/crewApi':a,
    '../../offline/upload-queue':{ sameQueueIdentity:()=>true },
    '../../api/crewRepairWorkflow':{repairErrorMessage:e=>e.message},
    '../../api/crewFieldDraft':{measurementTemplate:()=>({type:'Area'}),captureFieldPhoto:async(...args)=>calls.push(['camera',args[4],args[6]]),prepareFieldRepairClaim:async()=>calls.push(['claim']),
      prepareFieldRepairSupplement:async()=>calls.push(['revision'])},
    '../../api/crewBoundRepair':{ ...bound, openBoundRepair:async()=>{
      reads.push(task.id);if(changed) throw Error('assignment');
      return {last, pending:last && last.phase!=='CONFIRMED'?last:null, field:async()=>({draft,runtime:{api:{getFieldInspectionTaskDetailReal:async()=>({data:task})}}}),
        send:async(...args)=>{ calls.push(args); if(fail) throw Error('timeout'); }};
    }},
  });
  const props={owner:{actor},task,refreshParent:async()=>{}};
  const render=()=>{index=0; tree=ui.Execution(props);};
  const walk=n=>n && typeof n==='object' ? [n,...n.children.flatMap(walk)] : [];
  const flush=async()=>{await new Promise(r=>setImmediate(r));render();};
  render();
  return { calls, flush, reads, routes, nodes:()=>walk(tree),wrapper:()=>ui.CrewBoundRepair(props),text:()=>walk(tree).flatMap(n=>n.children).filter(s=>typeof s==='string').join(' '), titles:()=>walk(tree).map(n=>n.props.title).filter(Boolean),change:()=>{changed=true;}, press:async title=>{
    const b=walk(tree).find(n=>n.props.title===title);
    assert.ok(b,title);assert.ok(!b.props.disabled,title); b.props.onPress(); b.props.onPress(); await flush();
  }};
}
function boundary(scenario='',task=detail()){
  const owner={actor,role:'REPAIR_CREW',scope:'login',environment:'env'};
  let query,session=true,reads=0,result={isPending:true},tree;
  const useAuthStore=()=>({user:scenario==='guest'?null:{role_code:scenario==='wrong role'?'REPORTER':owner.role}});
  useAuthStore.subscribe=()=>()=>{};
  const react={createElement:(type,props,...children)=>({type,props:props||{},children})};
  const deps={react,'react-native':{StyleSheet:{create:x=>x}},'../../design-tokens':{warmColors:{},spacing:{},warmTypography:{}},
    '../../types/enums':{RoleCode:{REPAIR_CREW:owner.role}},'../../store/auth':{useAuthStore},
    '../../offline/upload-queue':{currentQueueIdentity:()=>owner,sameQueueIdentity:()=>session},
    '../../hooks/useCrewR4TaskFlow':{detectCrewR4Online:()=>true},'./CrewBoundRepair':{CrewBoundRepair:'Bound'},
    '../../api/crewFieldPointParent':{isFieldPointParent:()=>false},
    '../../api/crewApi':{...a,getFieldInspectionTaskDetailReal:async(p,t)=>{
      reads++;assert.equal(p,task.projectId);assert.equal(t,task.id);if(scenario==='session switch')session=false;
      return {data:task,etag:'"'+task.version+'"'};
    }},
    './crewHomeTones':{crewTaskKindPresentation:()=>({title:'Nhiệm vụ'})},
    '@tanstack/react-query':{useQuery:q=>{query=q;return result;}},
  };
  const panel=load('src/components/crew/CrewInspectionTaskReadPanel.tsx',deps);
  const route=load('app/(crew)/wo-detail.tsx',{react,'expo-router':{useLocalSearchParams:()=>({
    projectId:scenario==='no project'?'':task.projectId,id:scenario==='no task'?'':task.id})},
    '../../src/components/crew/CrewInspectionTaskReadPanel':panel});
  const entry=route.default();
  assert.equal(entry.type,panel.CrewInspectionTaskReadPanel);
  const render=()=>{tree=entry.type(entry.props);};render();
  const nodes=n=>n&&typeof n==='object'?[n,...n.children.flatMap(nodes)]:[];
  return {entry,get header(){return tree.props.header;},get reads(){return reads;},get enabled(){return query.enabled;},
    mounted:()=>nodes(tree).filter(n=>n.type==='Bound'),async read(){
      const data=await query.queryFn({signal:new AbortController().signal});result={data};render();
    }};
}
module.exports={mount,detail,actor,load,api,boundary};
