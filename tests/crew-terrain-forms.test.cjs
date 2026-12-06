const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const flatten=value=>Array.isArray(value)?Object.assign({},...value.filter(Boolean).map(flatten)):value??{};

function readback(context,assignmentId='assignment'){
  return screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
    exportName:'CrewRepairExecutionReadback',props:{context,taskId:'task',assignmentId},
    modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
  });
}
const timing=()=>({bindingId:'binding',taskId:'task',assignmentId:'assignment',finish:{claimedAt:'claimed',serverReceivedAt:'received',verifiedOriginalAt:null}});
const ftTiming=()=>({...timing(),missingReasons:['FINISH_ORIGINAL_TIME_UNVERIFIED'],reconciliationAvailability:'NO_SUPPORTED_PROOF_SOURCE',fastTrack:{supportedWorkflow:'HYBRID',timeReadiness:'INCOMPLETE',windowState:'OPEN',originalVerifiedStart:'2026-12-06T00:00:00Z',executionExpiresAt:'2026-12-07T00:00:00Z',serverNow:'2026-12-06T12:00:00Z'}});
const visible=s=>JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));

test('FastTrack durable sync never becomes verified time or acceptance',()=>{
  const t=ftTiming();t.finish={...t.finish,effectId:'00000000-0000-4000-8000-000000000001',originId:'00000000-0000-4000-8000-000000000002',originalActorId:'00000000-0000-4000-8000-000000000003',contentHash:'a'.repeat(64),timeProvenance:'UNCERTAIN',sync:{state:'COMMITTED',durableAcknowledgment:true}};
  const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
  assert.match(visible(s),/Đã đồng bộ hồ sơ/);assert.match(visible(s),/chưa đủ điều kiện nghiệm thu FastTrack/);
  assert.doesNotMatch(visible(s),/Đang đối soát|Đã nghiệm thu|Đủ điều kiện nghiệm thu/);
  s.nodes().find(n=>n.props.accessibilityRole==='button').props.onPress();s.render();
  assert.ok(s.nodes().some(n=>n.props.rows?.some(r=>r[1]==='NO_SUPPORTED_PROOF_SOURCE')));
  s.unmount();
});

test('FastTrack optional diagnostics remain backward compatible and unknown values fail closed',()=>{
  for(const t of [undefined,null,{...ftTiming(),bindingId:'other'}, {...ftTiming(),fastTrack:null}]){
    const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();assert.equal(s.nodes().length,0);s.unmount();
  }
  for(const sync of [undefined,null,{state:'FUTURE',durableAcknowledgment:true},{state:'COMMITTED',durableAcknowledgment:false}]){
    const t=ftTiming();t.finish={...t.finish,verifiedOriginalAt:'2026-12-06T11:00:00Z',timeProvenance:'FUTURE',sync};
    t.fastTrack.windowState='FUTURE';t.fastTrack.timeReadiness='TIME_SOURCES_ESTABLISHED';
    const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
    assert.match(visible(s),/chưa được xác minh/);assert.doesNotMatch(visible(s),/Đã đồng bộ hồ sơ|Đủ điều kiện|Còn .*phút/);s.unmount();
  }
});

test('FastTrack discloses attempt lineage and server authority only in technical details',()=>{
 const t=ftTiming();t.fastTrack.authorizationId='authorization';
 t.attempt={attemptId:'attempt',effectiveSubmissionId:'submission',startedAt:'start',finishedAt:'finish',timeProvenance:'UNCERTAIN'};
 const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
 assert.equal(s.nodes().some(n=>n.props.rows),false);
 s.nodes().find(n=>n.props.accessibilityRole==='button').props.onPress();s.render();
 const rows=s.nodes().find(n=>n.props.rows).props.rows;
 for(const value of ['authorization',t.fastTrack.serverNow,'attempt','submission','start','finish','UNCERTAIN'])assert.ok(rows.some(row=>row[1]===value),value);
 assert.doesNotMatch(visible(s),/Đã nghiệm thu|Đủ điều kiện nghiệm thu/);s.unmount();
});

for(const windowState of ['OPEN','EXPIRED','UNPROVEN','NOT_YET_OPEN'])test('FastTrack server window is informational only: '+windowState,()=>{
  const t=ftTiming();t.start=null;t.finish=null;t.fastTrack.windowState=windowState;
  t.fastTrack.serverNow=windowState==='EXPIRED'?'2026-12-08T00:00:00Z':windowState==='NOT_YET_OPEN'?'2026-12-05T00:00:00Z':'2026-12-06T12:00:00Z';
  if(windowState==='UNPROVEN')t.fastTrack.originalVerifiedStart=null;
  const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
  assert.match(visible(s),/kết nối mạng/);assert.match(visible(s),{OPEN:/Còn 720 phút/,EXPIRED:/Đã hết thời hạn/,UNPROVEN:/Chưa xác minh thời hạn/,NOT_YET_OPEN:/Chưa đến thời điểm/}[windowState]);
  assert.doesNotMatch(visible(s),/Đủ điều kiện nghiệm thu|Đã nghiệm thu/);s.unmount();
});

test('Terrain closeout disclosure preserves unverified timing and full readback after expansion',()=>{
  const s=readback({mode:'NORMAL',bindingId:'binding',executionTime:timing()});s.render();
  const text=()=>JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
  assert.match(text(),/Giờ gốc chưa xác minh/);
  const toggle=()=>s.nodes().find(n=>n.props.accessibilityRole==='button');
  assert.equal(toggle().props.accessibilityState.expanded,false);
  assert.ok(flatten(toggle().props.style).minHeight>=48);
  assert.doesNotMatch(text(),/PM đã chấp nhận|nghiệm thu/);
  toggle().props.onPress();s.render();
  assert.equal(toggle().props.accessibilityState.expanded,true);
  assert.ok(s.nodes().some(n=>typeof n.type==='function'&&n.type.name==='EventTime'&&n.props.event.claimedAt==='claimed'));
  s.unmount();
});

test('Terrain readback still rejects a different assignment or binding',()=>{
  for(const context of [
    {mode:'NORMAL',bindingId:'other',executionTime:timing()},
    {mode:'NORMAL',bindingId:'binding',executionTime:{...timing(),assignmentId:'other'}},
    {mode:'CONDITIONAL_FT',bindingId:'binding',executionTime:timing()},
  ]){
    const s=readback(context);s.render();assert.equal(s.nodes().length,0);s.unmount();
  }
});
