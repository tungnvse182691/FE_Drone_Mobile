const {test} = require('node:test');
const assert = require('node:assert/strict');
const {screen, deferred} = require('./helpers/roadfe-screen.cjs');

function fixture(check = async () => ({kind:'create',isCurrent:()=>true})) {
  let scope = 'session-a';
  const calls = [];
  const query = {isPending:false,isError:false,refetch:async()=>{},data:{pages:[]}};
  const s = screen('app/(reporter)/home.tsx', {modules:{
    '@tanstack/react-query':{useInfiniteQuery:()=>query},
    '../../src/api/authApi':{passwordSessionIdentity:()=>scope},
    '../../src/api/reporterApi':{reporterReportsOptions:()=>({}),canShowReportPages:()=>true,reportItemsFromPages:()=>[]},
    '../../src/components/AnimatedPressable':{AnimatedPressable:'AnimatedPressable'},
    '../../src/components/Card':{Card:'Card'},
    '../../src/store/reporter':{useReporterDraftScope:()=>({key:scope,invalidate:()=>{},capture:()=>{const captured=scope;return ()=>captured===scope;}})},
    '../../src/store/reporterRecovery':{
      listHistoricalReporterCommands:async()=>scope==='session-a'?[{id:'old-create',kind:'create'},{id:'old-supplement',kind:'supplement'}]:[],
      openHistoricalReporterCommand:async (id,isCurrent)=>{calls.push(id);const result=await check();return {...result,isCurrent:()=>isCurrent() && (result.isCurrent?.() ?? true)};},
    },
  }});
  s.h.login();
  const text = () => s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
  return {s,calls,text,switchSession:()=>{scope='session-b';s.h.login('REPORTER','other');s.render();}};
}

test('Reporter home shows the full current name and clears the greeting when the name is blank',()=>{
  const {s}=fixture();
  try {
    for(const [full_name, expected] of [[' Nguyễn   Thị An ', 'Chào Nguyễn Thị An!'],['  ','Trang chủ']]){
      const auth=s.h.getAuth();
      s.h.changeAuth({...auth,user:{...auth.user,full_name}});
      s.render();
      assert.equal(s.nodes().find(n=>n.type==='ReporterHeader').props.title, expected);
    }
  } finally {s.unmount();}
});

test('Reporter historical entry opens the original form only after explicit choice',async()=>{
  const f=fixture(),{s}=f;s.render();await s.flush();
  assert.ok(s.nodes().some(n=>n.props?.testID==='reporter-recovery-toggle'));
  assert.ok(!s.nodes().some(n=>n.props?.testID==='reporter-recovery-old-create'));
  s.tap('reporter-recovery-toggle');s.render();
  await s.tap('reporter-recovery-old-create');await s.flush();
  assert.deepEqual(f.calls,['old-create']);
  assert.ok(JSON.stringify(s.nav).includes('/(reporter)/report'));
});

test('An old check finishing after account switch cannot expose its result',async()=>{
  const pending=deferred(),f=fixture(()=>pending.promise),{s}=f;
  s.render();await s.flush();s.tap('reporter-recovery-toggle');s.render();
  const task=s.tap('reporter-recovery-old-supplement');
  f.switchSession();pending.resolve({resourceReadable:true});await task;await s.flush();
  assert.ok(!s.nodes().some(n=>n.props?.testID==='reporter-recovery-toggle'));
  assert.ok(!s.nodes().some(n=>n.props?.testID==='reporter-recovery-result'));
});

test('Reporter road image immediately follows the header outside the padded actions', async () => {
  const {s} = fixture();
  try {
    s.render(); await s.flush();
    const home = s.nodes().find(n => n.type === 'SafeAreaScreen');
    const [header, hero] = home.props.children;
    assert.equal(home.props.contentContainerStyle.padding, 0);
    assert.equal(header.type, 'ReporterHeader');
    assert.equal(hero.props.testID, 'reporter-home-overview');
    assert.equal(hero.props.children[0].type, 'OverviewRoadImage');
    const labels = s.nodes().filter(n => n.type === 'Text').map(n => n.props.children.flat().join(''));
    for (const label of ['Đã gửi', 'Đang xử lý', 'Đã khắc phục']) assert.ok(labels.includes(label), label);
    assert.doesNotMatch(labels.join(' '), /tiến độ công bố|Đang sửa|Đã nghiệm thu/);
  } finally { s.unmount(); }
});
