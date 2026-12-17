const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const same=(a,b)=>!b||['actor','scope','environment','role'].every(key=>a[key]===b[key]);
async function mount(rows,read=async()=>rows,section='overview',bundles=[],drafts=[]){
 const identity={actor:'crew',scope:'session',environment:'test',role:'REPAIR_CREW'};
 const s=screen('app/(crew)/sync.tsx',{expose:'CrewSyncContent',exportName:'CrewSyncContent',props:{identity,section},modules:{
  'expo-sqlite':{},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},
  '../../src/offline/database':{openDatabase:()=>({}),initDatabase:async()=>{}},
  '../../src/offline/upload-queue':{createQueueReader:()=>({read,cancel(){}}),sameQueueIdentity:same},
  '../../src/api/crewApi':{isCrewResourceId:()=>true},'../../src/store/auth':{},
  '../../src/api/crewTaskR4BundleStore':{listStoredCrewR4TaskBundles:async()=>bundles},
  '../../src/api/crewR4WorkDraft':{listCrewR4WorkDraftRows:async()=>drafts},
  '../../src/hooks/useCrewR4TaskFlow':{crewTaskFromR4Summary:task=>({...task,id:task.taskId})},
  '../../src/components/crew/CrewLocalDraftPanel':{CrewLocalDraftPanel:'CrewLocalDraftPanel'},
  '../../src/components/Toast':{Toast:'Toast'},
 }});s.render();await s.flush();return Object.assign(s,{identity});
}
test('empty legacy queue keeps FIELD R4 recovery scoped to its draft, assignment, snapshot and round',async()=>{
 const bundle={task:{projectId:'p',taskId:'t',assignmentId:'a',title:'Xác minh hiện trường'},snapshotId:'s',round:2};
 const s=await mount([],undefined,'overview',[bundle],[{rowKey:'point:target',draft:{submission:{receipts:[]}}}]);
 assert.equal(s.nodes().filter(n=>n.props.accessibilityRole==='tab').length,0);
 assert.ok(s.nodes().some(n=>n.type==='CrewLocalDraftPanel'));
 assert.match(JSON.stringify(s.nodes()),/Chờ gửi hoặc đối soát/);
 const row=s.nodes().find(n=>n.props.accessibilityRole==='button'&&JSON.stringify(n.props.children).includes('Điểm xác minh'));
 assert.ok(row);
 row.props.onPress();
 assert.equal(s.nav.at(-1).params.recoveryScope,JSON.stringify(['a','s',2,'point:target']));
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Hỗ trợ và khôi phục|Bàn giao hồ sơ/);
 s.unmount();
});
test('retained legacy commands remain visible without granting send or ACK authority',async()=>{
 const s=await mount([{id:'old',kind:'FIELD_SUBMISSION',status:'ACKED',attempt:1,max_attempts:3}]);
 const toggle=s.nodes().find(n=>n.props.accessibilityLabel==='Hồ sơ cũ cần đối soát');
 assert.ok(toggle);assert.equal(toggle.props.accessibilityState,undefined);
 toggle.props.onPress();s.render();
 assert.equal(s.nav[0].params.section,'legacy');
 const detail=await mount([{id:'old',kind:'FIELD_SUBMISSION',status:'ACKED',attempt:1,max_attempts:3}],undefined,'legacy');
 const text=JSON.stringify(detail.nodes());
 assert.match(text,/Phản hồi cũ chưa được đối soát/);
 assert.doesNotMatch(text,/Đã xác nhận|Đồng bộ ngay|Lần thử/);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Bàn giao hồ sơ/);
 detail.unmount();s.unmount();
});

test('refresh labels follow the real pending read, retain content and prevent duplicate taps',async()=>{
 let release,reads=0;
 const s=await mount([],()=>{reads++;return reads===1?Promise.resolve([]):new Promise(resolve=>{release=resolve;});});
 const button=()=>s.nodes().find(n=>n.props.accessibilityLabel==='Tải lại trạng thái đồng bộ');
 const text=()=>s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
 assert.match(text(),/Tải lại/);
 const pending=button().props.onPress();s.render();
 assert.equal(button().props.disabled,true);assert.equal(button().props.accessibilityState.busy,true);
 assert.match(text(),/Đang đọc…/);assert.doesNotMatch(text(),/Đồng bộ thành công/);
 assert.ok(s.nodes().some(n=>n.type==='CrewLocalDraftPanel'));
 await button().props.onPress();assert.equal(reads,2);
 release([]);await pending;await s.flush();
 assert.equal(button().props.disabled,false);assert.match(text(),/Tải lại/);
 s.unmount();
});
