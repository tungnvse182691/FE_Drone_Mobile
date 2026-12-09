const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
function fixture(pending=false,editable=false,rows){
 const gate=deferred();let changed,closed=0,saved=null;
 const user={id:'A',role_code:'REPAIR_CREW'};
 const store=selector=>selector({user});
 store.getState=()=>({localDraftReadIdentity:async()=>({actor:'A',role:'REPAIR_CREW',scope:'s',environment:'e'})});
 store.subscribe=fn=>{changed=fn;return()=>{};};
 const s=screen('src/components/LocalSavedDrafts.tsx',{exportName:'LocalSavedDrafts',props:{role:'REPAIR_CREW',onClose:()=>closed++},
 moduleFactories:{'react-native':({modules})=>({...modules['react-native'],FlatList:'FlatList',Keyboard:{dismiss(){}},BackHandler:{addEventListener:()=>({remove(){}})}})},
 modules:{'./Button':{Button:'Button'},'./InputField':{InputField:'InputField'},'../utils/crew-field-presentation':{fieldMeasurementTitle:()=> 'Diện tích'},'../store/auth':{useAuthStore:store},
 '../offline/localDraftRead':{loadLocalDraftSummaries:async()=>pending?gate.promise:rows??[{key:'local',reference:'saved-task',updatedAt:'2026-11-24T00:00:00Z',photoCount:2,measurementCount:1,hasCommand:!editable,editable,recordKind:'dossier',description:null}],
 openLocalCrewSavedDraft:async()=>({photoCount:2,measurements:[{type:'Area',unit:'m²',value:2}]}),openLocalCrewMeasurementDraft:async()=>({measurements:[{type:'Area',unit:'m²',value:2}]}),saveLocalCrewMeasurementDraft:async(handle,values)=>{saved={handle,values};}}}});
 return{s,change:()=>changed(),closed:()=>closed,gate,saved:()=>saved};
}
function text(s){
 const list=s.nodes().find(n=>n.type==='FlatList');
 const walk=n=>Array.isArray(n)?n.map(walk).join(' '):typeof n==='string'||typeof n==='number'?String(n):n?.props?walk(n.props.children):'';
 return list.props.data.map(item=>walk(list.props.renderItem({item}))).join(' ');
}
test('cold draft view displays saved counts and offers no submit or route action',async()=>{
 const f=fixture();f.s.render();await f.s.flush();
 assert.doesNotMatch(text(f.s),/Mã tham chiếu|saved-ta/);assert.ok(!text(f.s).includes('saved-task'));assert.match(text(f.s),/2\s+ảnh/);
 assert.ok(text(f.s).includes('Cần đối soát khi kết nối lại'));
 const footer=f.s.nodes().find(n=>n.type==='FlatList').props.ListFooterComponent;
 const button=footer.props.children.flat().find(n=>n?.type==='Button');
 assert.equal(button.props.title,'Quay lại khôi phục phiên');
 button.props.onPress();assert.equal(f.closed(),1);
 f.change();await f.s.flush();assert.equal(f.closed(),2);assert.ok(!text(f.s).includes('saved-task'));f.s.unmount();
});
test('late SQLite result after auth change cannot reveal old account drafts',async()=>{
 const f=fixture(true);f.s.render();await f.s.flush();f.change();
 f.gate.resolve([{key:'secret',reference:'old-account',photoCount:2,measurementCount:1,updatedAt:'2026-11-24T00:00:00Z'}]);
 await f.s.flush();assert.ok(!text(f.s).includes('old-account'));assert.equal(f.closed(),1);f.s.unmount();
});

test('cold Crew opens an unsent measurement, saves locally, and clears editor on auth change',async()=>{
 const f=fixture(false,true);f.s.render();await f.s.flush();
 const list=f.s.nodes().find(n=>n.type==='FlatList'),card=list.props.renderItem({item:list.props.data[0]});
 const edit=card.props.children.flat().find(n=>n?.type==='Button'&&n.props.title==='Chỉnh số đo nháp');
 assert.ok(edit);edit.props.onPress();await f.s.flush();
 f.s.nodes().find(n=>n.type==='InputField').props.onChangeText('3,5');await f.s.flush();
 f.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Lưu nháp trên thiết bị').props.onPress();await f.s.flush();
 assert.deepEqual(f.saved().values,['3,5']);assert.ok(!f.s.nodes().some(n=>n.type==='InputField'));
 f.change();await f.s.flush();assert.equal(f.closed(),1);f.s.unmount();
});


test('read-only saved dossier has a viewer and no edit action even with measurements',async()=>{
 const f=fixture();f.s.render();await f.s.flush();
 const list=f.s.nodes().find(n=>n.type==='FlatList'),card=list.props.renderItem({item:list.props.data[0]});
 const buttons=card.props.children.flat().filter(n=>n?.type==='Button');
 assert.ok(!buttons.some(n=>n.props.title==='Chỉnh số đo nháp'));
 buttons.find(n=>n.props.title==='Xem hồ sơ đã lưu').props.onPress();await f.s.flush();
 assert.ok(f.s.nodes().some(n=>n.type==='Text'&&JSON.stringify(n.props.children).includes('Chỉ xem')));
 assert.ok(!f.s.nodes().some(n=>n.type==='InputField'));f.change();await f.s.flush();assert.equal(f.closed(),1);f.s.unmount();
});


test('recovery retry shows real busy state and fences double tap while root stays mounted',async()=>{
 const gate=deferred();let calls=0;
 const state={authReady:false,authRestoreError:true,user:{id:'A',role_code:'REPAIR_CREW'},status:'VERIFIED_NEEDS_LOGIN',token:null,
 restoreRefreshToken:()=>{calls++;return gate.promise;},dismissAuthRestore(){}};
 const auth=Object.assign(selector=>selector(state),{getState:()=>state});
 const s=screen('app/_layout.tsx',{expose:'AuthGuard',exportName:'AuthGuard',props:{children:'Stack remains mounted'},modules:{
 '../src/components/AppFontGate':{AppFontGate:'AppFontGate'},'../src/store/auth':{useAuthStore:auth},
 '../src/api/uploads':{hasAuthenticatedSession:()=>false},'expo-router':{useSegments:()=>['(auth)'],useRouter:()=>({replace(){}})},
 '@tanstack/react-query':{QueryClient:class{}},'expo-font':{},'expo-status-bar':{},'@expo-google-fonts/roboto':{},'react-native-gesture-handler':{},'../src/components/Toast':{Toast:'Toast'},
 }});
 s.render();await s.flush();const button=s.nodes().find(n=>n.props.title==='Thử lại');
 button.props.onPress();button.props.onPress();await s.flush();assert.equal(calls,1);
 const busy=s.nodes().find(n=>n.props.title==='Đang kết nối lại…');assert.equal(busy.props.loading,true);assert.equal(busy.props.disabled,true);
 assert.equal(s.nodes().find(n=>n.props.title==='Đến màn đăng nhập').props.disabled,true);
 gate.resolve();await s.flush();assert.equal(s.nodes().find(n=>n.props.title==='Thử lại').props.disabled,false);s.unmount();
});


test('technical records stay behind disclosure and read-only unsigned dossier cannot gain edit action from counts',async()=>{
 const f=fixture(false,false,[{key:'draft',recordKind:'dossier',reference:'task',taskCode:'REAL-task',taskKind:'Chỉ đo kiểm',photoCount:1,measurementCount:2,hasCommand:false,editable:false,updatedAt:'2026-11-24T00:00:00Z'},
 {key:'journal',recordKind:'technical',referenceLabel:'Lệnh đồng bộ',hasCommand:true,measurementCount:0,photoCount:0,updatedAt:'2026-11-24T00:00:00Z'}]);
 f.s.render();await f.s.flush();const list=()=>f.s.nodes().find(n=>n.type==='FlatList');
 assert.equal(list().props.data.length,1);assert.match(text(f.s),/REAL-task/);assert.match(text(f.s),/Chỉ đo kiểm/);
 const card=list().props.renderItem({item:list().props.data[0]});assert.ok(!card.props.children.flat().some(n=>n?.props?.title==='Chỉnh số đo nháp'));
 const toggle=list().props.ListFooterComponent.props.children.flat().find(n=>n?.props?.title==='Xem nhật ký kỹ thuật (1)');
 toggle.props.onPress();await f.s.flush();assert.equal(list().props.data.length,2);f.s.unmount();
});
