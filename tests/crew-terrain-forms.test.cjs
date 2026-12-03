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
