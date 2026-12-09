const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen,harness}=require('./helpers/roadfe-screen.cjs');
const labels=harness().load('src/api/crewFieldDiscovery.ts');
const remote={id:'0012abcd-0000-4000-8000-000000000001',state:'PENDING_PM',reasonCodes:['field_observation_grant_not_active','field_observation_grant_required'],history:[],defectId:null};
const text=s=>JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
function mount(record=remote){return screen('app/(crew)/field-discovery.tsx',{expose:'DiscoveryResultCard',exportName:'DiscoveryResultCard',props:{remote:record},modules:{'./tasks':{},'../../src/components/AppHeader':{},'../../src/components/ViewFinder':{},'../../src/components/drone/RecordingDateTimeField':{},'../../src/api/crewFieldDiscovery':labels,'../../src/components/DisplayCodeText':{DisplayCodeText:'DisplayCodeText'}}});}
test('G02 server-confirmed pending result shows summary with complete reasons collapsed by default',()=>{
 const s=mount();s.render();
 assert.match(text(s),/Chờ quản lý xem xét/);assert.match(text(s),/Máy chủ đã nhận/);
 const disclosure=()=>s.nodes().find(n=>n.props.accessibilityLabel==='Vì sao chưa thể sửa nhanh?');
 assert.equal(disclosure().props.accessibilityState.expanded,false);
 for(const code of remote.reasonCodes)assert.ok(!text(s).includes(labels.discoveryReason(code)));
 disclosure().props.onPress();s.render();assert.equal(disclosure().props.accessibilityState.expanded,true);
 for(const code of remote.reasonCodes)assert.ok(text(s).includes(labels.discoveryReason(code)));
 disclosure().props.onPress();s.render();assert.equal(disclosure().props.accessibilityState.expanded,false);
});
test('G02 a server draft never uses the submitted summary and keeps manager decision text',()=>{
 const s=mount({...remote,state:'DRAFT',reasonCodes:[],history:[{id:'h',kind:'DECISION',payload:{reason:'Cần xác minh vị trí'}}]});s.render();
 assert.match(text(s),/Nháp ghi nhận/);assert.doesNotMatch(text(s),/Máy chủ đã nhận/);assert.match(text(s),/Cần xác minh vị trí/);
});
