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
test('NORMAL embedded closeout moves missing time diagnostics into technical details',()=>{
 const executionTime=timing();
 executionTime.finish.timeAssessment={status:'METADATA_MISSING'};
 const s=screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
  exportName:'CrewRepairExecutionReadback',props:{context:{mode:'NORMAL',status:'Submitted',bindingId:'binding',executionTime},taskId:'task',assignmentId:'assignment',embedded:true},
  modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
 });s.render();
 assert.doesNotMatch(visible(s),/Giờ gốc chưa xác minh|Thời gian và kết quả duyệt|Đã nộp hồ sơ/);
 assert.equal(s.nodes().some(n=>n.props.rows),false);
 s.nodes().find(n=>n.props.accessibilityRole==='button').props.onPress();s.render();
 assert.doesNotMatch(visible(s),/Giờ gốc chưa xác minh|Đã nộp hồ sơ/);
 assert.ok(s.nodes().some(n=>n.type?.name==='EventTime'&&n.props.compact));
 const technical=s.nodes().find(n=>n.props.rows).props.rows;
 assert.ok(technical.some(([label,value])=>label==='Xác minh giờ gốc'&&value==='Giờ gốc chưa xác minh.'));
 assert.ok(technical.some(([label,value])=>label==='Kết thúc · đối chiếu giờ'&&value==='Hồ sơ chưa có dữ liệu đối chiếu giờ.'));
 s.unmount();
});

test('NORMAL compact event shows declared and received hours without repeating missing diagnostics',()=>{
 const s=screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
  expose:'EventTime',exportName:'EventTime',props:{title:'Kết thúc thi công',compact:true,event:{...timing().finish,timeAssessment:{status:'METADATA_MISSING'}}},
  modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
 });s.render();
 const rows=s.nodes().filter(n=>n.type?.name==='TimeRow').map(n=>[n.props.label,n.props.value]);
 assert.deepEqual(rows,[['Crew khai báo','claimed'],['Máy chủ nhận','received']]);
 assert.doesNotMatch(visible(s),/Giờ gốc chưa|Hồ sơ chưa có dữ liệu đối chiếu giờ/);s.unmount();
});

test('G03 compact time rows retain declared, received and verified instants without claiming physical work verification',()=>{
 const s=screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
  expose:'EventTime',exportName:'EventTime',props:{title:'Bắt đầu thi công',compact:true,strict:true,event:{claimedAt:'claimed',serverReceivedAt:'received',verifiedOriginalAt:'2026-12-04T02:21:00Z',timeProvenance:'VERIFIED_ONLINE'}},
  modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
 });s.render();
 const rows=s.nodes().filter(n=>n.type?.name==='TimeRow').map(n=>[n.props.label,n.props.value]);
 assert.deepEqual(rows,[['Crew khai báo','claimed'],['Máy chủ nhận','received'],['Xác minh online','2026-12-04T02:21:00Z']]);
 assert.doesNotMatch(visible(s),/Giờ gốc xác minh|nghiệm thu/);s.unmount();
});

test('FastTrack durable sync never becomes verified time or acceptance',()=>{
  const t=ftTiming();t.finish={...t.finish,effectId:'00000000-0000-4000-8000-000000000001',originId:'00000000-0000-4000-8000-000000000002',originalActorId:'00000000-0000-4000-8000-000000000003',contentHash:'a'.repeat(64),timeProvenance:'UNCERTAIN',sync:{state:'COMMITTED',durableAcknowledgment:true}};
  const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
  assert.match(visible(s),/Máy chủ đã xác nhận thao tác ký/);assert.match(visible(s),/Giờ thi công gốc chưa được xác minh/);
  assert.doesNotMatch(visible(s),/Đang đối soát|Đã nghiệm thu|Đủ điều kiện nghiệm thu/);
  s.nodes().find(n=>n.props.accessibilityRole==='button').props.onPress();s.render();
  assert.ok(s.nodes().some(n=>n.props.rows?.some(r=>r[1]==='NO_SUPPORTED_PROOF_SOURCE')));
  s.unmount();
});

test('FastTrack distinguishes verified online events from unverified physical execution time',()=>{
  const t=ftTiming();
  t.start={claimedAt:'2026-12-06T10:00:00Z',serverReceivedAt:'2026-12-06T10:00:00Z',verifiedOriginalAt:'2026-12-06T10:00:00Z',timeProvenance:'VERIFIED_ONLINE'};
  t.finish={claimedAt:'2026-12-06T11:00:00Z',serverReceivedAt:'2026-12-06T11:00:00Z',verifiedOriginalAt:'2026-12-06T11:00:00Z',timeProvenance:'VERIFIED_ONLINE'};
  t.fastTrack.timeReconciliation={eventPattern:'ONLINE',status:'SERVER_EVENTS_IN_WINDOW',startSource:'SERVER_ONLINE',finishSource:'SERVER_ONLINE',originalTimeVerified:false};
  const s=readback({mode:'FAST_TRACK',status:'Submitted',bindingId:'binding',executionTime:t});s.render();
  assert.match(visible(s),/Các mốc thao tác đã xác minh online\. Chưa xác minh thời gian thi công thực tế\./);
  assert.match(visible(s),/Máy chủ ghi nhận trong hạn/);
  assert.doesNotMatch(visible(s),/Giờ thi công gốc chưa được xác minh/);
  s.unmount();

  // VERIFIED_OFFLINE is not accepted by FastTrack contract and must remain unverified.
  const offline=ftTiming();
  offline.start={claimedAt:'2026-12-06T10:00:00Z',serverReceivedAt:'2026-12-06T10:05:00Z',verifiedOriginalAt:'2026-12-06T10:00:00Z',timeProvenance:'VERIFIED_OFFLINE'};
  offline.finish={claimedAt:'2026-12-06T11:00:00Z',serverReceivedAt:'2026-12-06T11:05:00Z',verifiedOriginalAt:'2026-12-06T11:00:00Z',timeProvenance:'VERIFIED_OFFLINE'};
  const so=readback({mode:'FAST_TRACK',status:'Submitted',bindingId:'binding',executionTime:offline});so.render();
  assert.match(visible(so),/Giờ thi công gốc chưa được xác minh/);
  assert.doesNotMatch(visible(so),/đã xác minh online/);
  so.unmount();
});

test('FastTrack summary variant links to dedicated screen and detail variant preserves durable receipt without duplicate reconciliation',()=>{
  let opened=0;
  const t=ftTiming();
  t.start={claimedAt:'2026-12-06T10:00:00Z',serverReceivedAt:'2026-12-06T10:00:00Z',verifiedOriginalAt:'2026-12-06T10:00:00Z',timeProvenance:'VERIFIED_ONLINE'};
  t.finish={claimedAt:'2026-12-06T11:00:00Z',serverReceivedAt:'2026-12-06T11:05:00Z',verifiedOriginalAt:null,timeProvenance:'UNCERTAIN',
    effectId:'00000000-0000-4000-8000-000000000001',originId:'00000000-0000-4000-8000-000000000002',
    originalActorId:'00000000-0000-4000-8000-000000000003',contentHash:'a'.repeat(64),sync:{state:'COMMITTED',durableAcknowledgment:true}};
  t.fastTrack.timeReconciliation={eventPattern:'MIXED',status:'ADMISSIONS_IN_WINDOW',startSource:'SERVER_ONLINE',finishSource:'SIGNED_CLAIM',originalTimeVerified:false};
  const ctx={mode:'FAST_TRACK',status:'Submitted',bindingId:'binding',executionTime:t};
  const sum=screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
    exportName:'CrewRepairExecutionReadback',props:{context:ctx,taskId:'task',assignmentId:'assignment',variant:'summary',onOpenDetails:()=>{opened++;}},
    modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
  });
  sum.render();
  assert.doesNotMatch(visible(sum),/Bắt đầu thi công|Kết thúc thi công|HYBRID/);
  sum.nodes().find(n=>n.props.accessibilityLabel==='Xem chi tiết thời gian và đối chiếu').props.onPress();
  assert.equal(opened,1);sum.unmount();

  const det=screen('src/components/crew/CrewRepairExecutionReadback.tsx',{
    exportName:'CrewRepairExecutionReadback',props:{context:ctx,taskId:'task',assignmentId:'assignment',variant:'detail'},
    modules:{'./CrewTaskFacts':{crewHistoryTime:value=>value}},
  });
  det.render();
  assert.match(visible(det),/Máy chủ ghi nhận trong hạn\./);
  assert.doesNotMatch(visible(det),/Máy chủ tiếp nhận cả hai mốc trong thời hạn\./);
  assert.match(visible(det),/Mốc thi công/);
  const rows=det.nodes().find(n=>n.props.rows).props.rows;
  assert.ok(rows.some(r=>r[0]==='Kết thúc · đồng bộ'&&r[1].includes('COMMITTED')&&r[1].includes('durable')));
  det.unmount();
});

test('FastTrack optional diagnostics remain backward compatible and unknown values fail closed',()=>{
  for(const t of [undefined,null,{...ftTiming(),bindingId:'other'}, {...ftTiming(),fastTrack:null}]){
    const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();assert.equal(s.nodes().length,0);s.unmount();
  }
  for(const sync of [undefined,null,{state:'FUTURE',durableAcknowledgment:true},{state:'COMMITTED',durableAcknowledgment:false}]){
    const t=ftTiming();t.finish={...t.finish,verifiedOriginalAt:'2026-12-06T11:00:00Z',timeProvenance:'FUTURE',sync};
    t.fastTrack.windowState='FUTURE';t.fastTrack.timeReadiness='TIME_SOURCES_ESTABLISHED';
    const s=readback({mode:'FAST_TRACK',bindingId:'binding',executionTime:t});s.render();
    assert.match(visible(s),/chưa được xác minh/);assert.doesNotMatch(visible(s),/Máy chủ đã xác nhận thao tác ký|Đủ điều kiện|Còn .*phút/);s.unmount();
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

const ftContext = () => ({mode:'FAST_TRACK', status:'Submitted', itemId:'item', bindingId:'binding',
  executionTime:ftTiming(), attempt:{attemptId:'attempt', effectiveSubmissionId:'submission', review:null}});

for (const [pattern, status, eligibleLane, sources] of [
  ['ONLINE', 'SERVER_EVENTS_IN_WINDOW', null, ['SERVER_ONLINE', 'SERVER_ONLINE']],
  ['FULL_SIGNED', 'ADMISSIONS_IN_WINDOW', 'offlineReview', ['SIGNED_CLAIM', 'SIGNED_CLAIM']],
  ['MIXED', 'ADMISSIONS_IN_WINDOW', 'reconciledReview', ['SERVER_ONLINE', 'SIGNED_CLAIM']],
  ['MIXED', 'ADMISSIONS_IN_WINDOW', 'reconciledReview', ['SIGNED_CLAIM', 'SERVER_ONLINE']],
  ['FULL_SIGNED', 'FINISH_RECEIVED_AFTER_WINDOW', 'reconciledReview', ['SIGNED_CLAIM', 'SIGNED_CLAIM']],
  ['FULL_SIGNED', 'START_ADMISSION_OUTSIDE_WINDOW', null, ['SIGNED_CLAIM', 'SIGNED_CLAIM']],
  ['MIXED', 'SOURCE_CONTRADICTORY', null, ['SERVER_ONLINE', 'SIGNED_CLAIM']],
]) test(`FastTrack ${pattern} ${sources.join('/')} ${status} requires explicit review eligibility`, () => {
  const context = ftContext();
  const ft = context.executionTime.fastTrack;
  ft.timeReconciliation = {eventPattern:pattern, status, startSource:sources[0], finishSource:sources[1], originalTimeVerified:false};
  ft.offlineReview = {eligible:false, missingReasons:['fast_track_offline_original_window_conflict']};
  ft.reconciledReview = {eligible:false, missingReasons:[]};
  const s = readback(context);s.render();
  assert.doesNotMatch(visible(s), /đủ điều kiện để PM|PM đã chấp nhận|đã xác nhận đóng/);
  s.unmount();
  if (eligibleLane) {
    ft[eligibleLane].eligible = true;
    const eligible = readback(context);eligible.render();
    assert.match(visible(eligible), /đủ điều kiện để PM/);
    assert.match(visible(eligible), /Giờ thi công gốc chưa được xác minh/);
    assert.doesNotMatch(visible(eligible), /PM đã chấp nhận|đã xác nhận đóng/);eligible.unmount();
  }
});

for (const basis of ['FT_SIGNED_EVIDENCE_REVIEW_V1', 'FT_RECONCILED_EVIDENCE_REVIEW_V2'])
  test(`FastTrack review and final stay bound to the effective submission: ${basis}`, () => {
    const context = ftContext();
    context.status = 'Reviewed';
    context.attempt.review = {reviewId:'review', decision:'ACCEPT'};
    context.executionTime.fastTrack.reconciledReview = {eligible:false, missingReasons:[], currentDecision:{
      basis, reviewId:'review', itemId:'item', bindingId:'binding', taskId:'task', assignmentId:'assignment',
      attemptId:'attempt', submissionId:'submission', originalTimeVerified:false, executionTimeCompliance:'NOT_VERIFIED',
    }};
    const text = () => { const s=readback(context);s.render();const value=visible(s);s.unmount();return value; };
    assert.match(text(), /PM đã chấp nhận theo chứng cứ.*chờ xác nhận đóng/);
    context.status = 'Confirmed';context.finalDecision={result:'CONFIRMED'};
    assert.match(text(), /PM đã xác nhận đóng hạng mục/);
    assert.match(text(), /Giờ thi công gốc chưa được xác minh/);
    context.status='CorrectionRequired';context.attempt.review={reviewId:'supplement', decision:'SUPPLEMENT'};
    assert.match(text(), /PM yêu cầu bổ sung hồ sơ/);
    assert.doesNotMatch(text(), /PM đã chấp nhận|đã xác nhận đóng/);
    context.status='Submitted';context.attempt={attemptId:'attempt',effectiveSubmissionId:'revision',review:null};
    assert.match(text(), /Đã nộp hồ sơ.*chờ PM đánh giá/);
    assert.doesNotMatch(text(), /PM đã chấp nhận|đã xác nhận đóng/);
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
