const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
test('Crew task states have distinct colors and icons, with the full readable label',()=>{
 const tones=[];
 for(const status of ['NewAssigned','Accepted','InProgress','Submitted','Completed','SupplementRequired']){
  const label='Trạng thái '+status;
  const s=screen('src/components/CrewTaskStatus.tsx',{exportName:'CrewTaskStatus',props:{status,label}});
  s.render();
  const text=s.nodes().find(n=>n.type==='Text');assert.ok(text.props.children.includes(label));
  const root=s.nodes().find(n=>n.type==='View');tones.push(root.props.style[1].backgroundColor);
  assert.ok(s.nodes().some(n=>n.type==='MaterialIcons'&&n.props.name));s.unmount();
 }
 assert.equal(new Set(tones).size,tones.length);
});

test('R4 ACCEPTED is a short checked badge with the complete accessible label',()=>{
 const s=screen('src/components/CrewTaskStatus.tsx',{exportName:'CrewTaskStatus',props:{status:'ACCEPTED',label:'Đã nhận nhiệm vụ'}});
 s.render();
 const text=s.nodes().find(n=>n.type==='Text');
 assert.equal(text.props.children.join(''),'Đã nhận');
 assert.equal(text.props.numberOfLines,1);
 assert.equal(s.nodes().find(n=>n.type==='View').props.accessibilityLabel,'Đã nhận nhiệm vụ');
 assert.ok(s.nodes().some(n=>n.type==='MaterialIcons'&&n.props.name==='check-circle-outline'));
 s.unmount();
});
