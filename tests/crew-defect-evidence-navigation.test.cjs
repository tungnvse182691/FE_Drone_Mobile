const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const components={'../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'}};

test('Crew defect summary opens submitted evidence for the same task',async()=>{
 let navigation;
 const s=screen('app/(crew)/report-defect.tsx',{
  expose:'CrewReportDefectScreenContent',exportName:'CrewReportDefectScreenContent',
  props:{task:{id:'task-a',projectId:'project-a',detail:{latestSubmissionId:'submission-a'}}},
  modules:{...components,'./tasks':{},'expo-router':{useRouter:()=>({push:value=>navigation=value})}},
 });
 s.render();await s.press('Xem hồ sơ đã nộp');
 assert.deepEqual(JSON.parse(JSON.stringify(navigation)),{pathname:'/(crew)/field-review',params:{id:'task-a',projectId:'project-a'}});
 s.unmount();
});

test('Crew defect summary does not claim a submitted record when none exists',()=>{
 const s=screen('app/(crew)/report-defect.tsx',{
  expose:'CrewReportDefectScreenContent',exportName:'CrewReportDefectScreenContent',
  props:{task:{id:'task-a',projectId:'project-a',detail:{}}},modules:{...components,'./tasks':{}},
 });
 s.render();assert.ok(!s.nodes().some(n=>n.props.title==='Xem hồ sơ đã nộp'));s.unmount();
});

test('defect summary suppresses only exact repeated notes and preserves distinct instructions',()=>{
 for(const instructions of ['  Nhiệm vụ QA  ','Kiểm tra khe nối trước khi đo']){
  const s=screen('app/(crew)/report-defect.tsx',{expose:'CrewReportDefectScreenContent',exportName:'CrewReportDefectScreenContent',props:{task:{id:'task-a',projectId:'project-a',title:'Nhiệm vụ QA',detail:{instructions}}},modules:{...components,'./tasks':{}}});
  s.render();const text=s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ');
  assert.equal(text.includes('Ghi chú nhiệm vụ'),instructions.trim()!=='Nhiệm vụ QA');
  if(instructions.trim()!=='Nhiệm vụ QA')assert.ok(text.includes(instructions));s.unmount();
 }
});
test('defect summary keeps header back without a duplicate footer and preserves zero coordinates',()=>{
 let backs=0;const s=screen('app/(crew)/report-defect.tsx',{expose:'CrewReportDefectScreenContent',exportName:'CrewReportDefectScreenContent',props:{task:{id:'task-a',projectId:'project-a',coordinates:{latitude:0,longitude:0},detail:{firstStartOriginId:'start'}}},modules:{...components,'./tasks':{},'expo-router':{useRouter:()=>({back:()=>backs++})}}});
 s.render();assert.match(JSON.stringify(s.nodes().map(n=>n.props.children)),/0.000000, 0.000000/);
 const header=s.nodes().find(n=>n.type==='SafeAreaScreen').props.header;
 assert.equal(header.props.showBack,true);header.props.onBack();assert.equal(backs,1);
 assert.ok(!s.nodes().some(n=>n.props.title==='Về chi tiết nhiệm vụ'));s.unmount();
});
