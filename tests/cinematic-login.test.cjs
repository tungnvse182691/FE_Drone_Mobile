const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const flat=s=>Array.isArray(s)?Object.assign({},...s.filter(Boolean).map(flat)):s??{};

function motion({reduced=false,paused=false,reject=false,foreground='active'}={}) {
 const preference=deferred(),listeners=new Map(),removed=[],timings=[],runs=[];
 class Value {constructor(value){this.value=value;}setValue(v){this.value=v;}stopAnimation(){}interpolate(){return this;}}
 const listen=(prefix)=>(name,fn)=>{listeners.set(prefix+name,fn);return{remove(){removed.push(prefix+name);listeners.delete(prefix+name);}};};
 const s=screen('src/components/login/LoginMotion.tsx',{exportName:'useLoginMotion',props:paused,modules:{'react-native':{
  Animated:{View:'View',Value,timing:(value,config)=>{timings.push(config);return{value,config};},parallel:items=>{const run={items,started:false,stopped:false,start(){this.started=true;},stop(){this.stopped=true;}};runs.push(run);return run;}},
  Easing:{out:x=>x,cubic:'cubic'},AccessibilityInfo:{addEventListener:listen('motion:'),isReduceMotionEnabled:()=>preference.promise},
  AppState:{currentState:foreground,addEventListener:listen('app:')},Keyboard:{isVisible:()=>false,addListener:listen('key:')},
 }}});
 s.render();
 return {s,listeners,removed,timings,runs,async resolve(){if(reject)preference.reject(Error('unavailable'));else preference.resolve(reduced);await s.flush();}};
}

test('Login motion uses native entrances and settles on background, keyboard and route blur',async()=>{
 const m=motion();assert.equal(m.runs.length,0);await m.resolve();assert.equal(m.runs.length,1);
 assert.equal(m.runs[0].started,true);assert.equal(m.timings.length,3);
 for(const t of m.timings){assert.equal(t.useNativeDriver,true);assert.equal(t.isInteraction,false);assert.ok(t.duration>=250&&t.duration<=500);}
 m.listeners.get('key:keyboardDidShow')();assert.equal(m.runs[0].stopped,true);
 assert.ok(m.s.slots.filter(x=>typeof x?.current?.value==='number').every(x=>x.current.value===1));
 m.listeners.get('app:change')('background');m.listeners.get('app:change')('active');assert.equal(m.runs.length,1);
 m.s.blur();assert.equal(m.listeners.size,0);assert.equal(m.removed.length,4);m.s.unmount();
});
for(const options of [{reduced:true},{reject:true},{paused:true},{foreground:'background'}])test('Login keeps a static accessible fallback '+JSON.stringify(options),async()=>{
 const m=motion(options);await m.resolve();assert.equal(m.runs.length,0);m.s.unmount();assert.equal(m.listeners.size,0);
});
test('Live Reduced Motion wins over stale preference and stops active animation',async()=>{
 const m=motion();m.listeners.get('motion:reduceMotionChanged')(true);await m.resolve();assert.equal(m.runs.length,0);
 m.listeners.get('motion:reduceMotionChanged')(false);assert.equal(m.runs.length,1);
 m.listeners.get('motion:reduceMotionChanged')(true);assert.equal(m.runs[0].stopped,true);m.s.unmount();
});
test('Late accessibility result cannot restart animation after leaving Login',async()=>{
 const m=motion();m.s.blur();await m.resolve();assert.equal(m.runs.length,0);m.s.unmount();
});
test('Cinematic field forwards native input semantics and visibly marks focus without changing value',async()=>{
 const changes=[];const s=screen('src/components/login/CinematicLoginField.tsx',{exportName:'CinematicLoginField',props:{label:'Mật khẩu',value:'synthetic-only',onChangeText:x=>changes.push(x),secureTextEntry:true,autoCorrect:false}});
 s.render();const input=()=>s.nodes().find(n=>n.type==='TextInput');
 const row=()=>flat(s.nodes().find(n=>flat(n.props.style).flexDirection==='row').props.style);
 const height=row().height;
 assert.ok(height>=48);assert.equal(input().props.multiline,false);
 assert.equal(input().props.accessibilityLabel,'Mật khẩu');assert.equal(input().props.secureTextEntry,true);assert.equal(input().props.autoCapitalize,'none');
 input().props.onFocus();await s.flush();assert.ok(s.nodes().some(n=>flat(n.props.style).borderColor==='#FFB676'));
 assert.equal(row().height,height);
 assert.equal(input().props.value,'synthetic-only');input().props.onChangeText('changed');assert.deepEqual(changes,['changed']);
 input().props.onBlur();await s.flush();assert.ok(!s.nodes().some(n=>flat(n.props.style).borderColor==='#FFB676'));
 assert.equal(row().height,height);s.unmount();
});
