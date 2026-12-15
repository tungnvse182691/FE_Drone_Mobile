const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {screen}=require('./helpers/roadfe-screen.cjs');
const text=s=>JSON.stringify(s.nodes().map(n=>n.props.children));
test('HARDEN02 mounted Drone home has unknown safety, keeps real list fetch',async()=>{
 let reads=0,legacyReads=0;const s=screen('app/(drone)/home.tsx',{modules:{
  '../../src/api/droneB6Api':{listDroneMissionsM15:async()=>{reads++;return {items:[],nextCursor:null};}},
  '../../src/api/droneApi':{listOperatorSurveyTasksReal:async()=>{legacyReads++;return {items:[]};}},
  '../../src/api/operator-task-view':{operatorTaskDisplayCode:id=>id,operatorTaskStatusLabel:()=>''},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},
  '../../src/components/drone/OperatorTaskRow':{OperatorTaskRow:'OperatorTaskRow',OperatorTaskSkeleton:'OperatorTaskSkeleton'},
  '../../src/components/Chip':{Chip:'Chip'},'../../src/components/EmptyState':{EmptyState:'EmptyState'},
  '../../src/components/AnimatedPressable':{AnimatedPressable:'AnimatedPressable'},
 }});s.h.login('DRONE_OPERATOR','11111111-1111-4111-8111-111111111111');s.render();await s.flush();assert.equal(reads,1);assert.equal(legacyReads,0);
 assert.doesNotMatch(text(s),/Sẵn sàng bay|Thời tiết: An toàn bay|Thiết bị: Sẵn sàng/);
 assert.match(text(s),/Chưa có chuyến đến hạn/);s.unmount();
});
for(const route of ['progress','complete'])test('HARDEN02 '+route+' uses one guarded NORMAL panel without dormant legacy mutations',()=>{
 const code=fs.readFileSync('app/(crew)/'+route+'.tsx','utf8');
 assert.doesNotMatch(code,/startRepairExecutionReal|finishRepairExecutionReal|submitRepairAttemptReal|stableUuid|api\/mock|enqueue\(/);
 const s=screen('app/(crew)/'+route+'.tsx',{modules:{'./tasks':{...require('./helpers/crew-ui-labels.cjs'),CrewTaskBoundary:'Boundary'},'expo-router':{useRouter:()=>({})},'../../src/components/AppHeader':{AppHeader:'Header'},'../../src/components/Card':{Card:'Card'},'../../src/components/crew/NormalRepairPanel':{NormalRepairPanel:'Panel'}}});s.render();
 const boundary=s.nodes().find(n=>n.type==='Boundary');assert.equal(boundary.props.operational,false);
 const tree=boundary.props.children[0]({id:'task',projectId:'project',status:'Assigned',detail:{mode:'NORMAL'}});
 assert.equal(JSON.stringify(tree).split('\"type\":\"Panel\"').length-1,1);assert.equal(s.h.calls.length,0);s.unmount();
});
test('HARDEN02 live task labels never load seed or invented HH prefix',()=>{
 const {harness}=require('./helpers/roadfe-screen.cjs'),h=harness();
 const view=h.load('src/api/operator-task-view.ts');
 assert.doesNotMatch(fs.readFileSync('src/api/operator-task-view.ts','utf8'),/import.*mock/);
 assert.equal(view.operatorTaskDisplayCode('12345678-aaaa-bbbb-cccc-123456789abc'),'12345678');
});
test('HARDEN02 bootstrap has no dormant mock transport',()=>{
 assert.doesNotMatch(fs.readFileSync('src/hooks/useRepairBootstrap.ts','utf8'),/from ['"].*mock|mockCrewRepairTransport|USE_MOCK_CREW_REPAIR/);
});
test('HARDEN02 unused Drone upload pipelines cannot expose fake or unjournalled dispatch',()=>{
 assert.equal(fs.existsSync('src/api/operator-uploads.ts'),false);
 assert.doesNotMatch(fs.readFileSync('src/api/droneApi.ts','utf8'),/export async function uploadOperatorFileReal/);
});
test('FE-BUG-01 auth refresh restore starts from RootLayout effect, not module evaluation',()=>{
 const auth=fs.readFileSync('src/store/auth.ts','utf8');
 const layout=fs.readFileSync('app/_layout.tsx','utf8');
 assert.doesNotMatch(auth,/void useAuthStore\.getState\(\)\.restoreRefreshToken\(\)/);
 assert.match(layout,/useEffect\(\(\) => \{[\s\S]*restoreRefreshToken/s);
});
