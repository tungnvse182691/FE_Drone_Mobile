const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {screen}=require('./helpers/roadfe-screen.cjs');

function drone(file,extra={}) {
 const component=name=>({[name]:name});
 const s=screen(`app/(drone)/${file}.tsx`,{...extra,modules:{
  '../../src/components/AppHeader':component('AppHeader'),
  '../../src/components/Card':component('Card'),
  '../../src/components/AnimatedPressable':component('AnimatedPressable'),
  ...(extra.modules??{}),
 }});
 s.h.login('DRONE_OPERATOR','fixture-operator');
 return s;
}

test('Operator Home isolates legacy B6 production entrypoints',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app/(drone)/home.tsx'),'utf8');
 for(const token of ['droneB6Api','listDroneMissionsM15','missionId','legId','uploadTargetId','b6-']){
  assert.doesNotMatch(source,new RegExp(token.replace('-', '\\-')),`unexpected Home reference: ${token}`);
 }
});

test('Operator Home keeps Survey V2 as the only task entry',()=>{
 const routes=[];
 const s=drone('home', {
  moduleFactories:{'expo-router':({modules})=>({...modules['expo-router'],useRouter:()=>({push:r=>routes.push(r)})})},
 });
 s.render();
 const entry=s.nodes().find(n=>n.props?.testID==='survey-v2-home-entry');
 assert.ok(entry);
 assert.match(JSON.stringify(s.nodes()),/Nhiệm vụ khảo sát/);
 const open=s.nodes().find(n=>n.props?.testID==='open-survey-v2-tasks');
 assert.ok(open);
 open.props.onPress();
 assert.deepEqual(routes,['/(drone)/requests']);
 assert.doesNotMatch(JSON.stringify(routes),/missionId|legId|uploadTargetId/);
 s.unmount();
});
