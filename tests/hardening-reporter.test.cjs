const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
test('HARDEN Reporter auth guard goes Home without reading or adopting a pending draft',async()=>{
 const nav=[],user={id:'reporter-A',role_code:'REPORTER',must_change_password:false};
 const state={user,token:'jwt-A',status:'AUTHENTICATED'};
 const segments=['(auth)'];const router={replace:p=>nav.push(p)},auth=Object.assign(f=>f(state),{getState:()=>state});
 let restoreCalls=0;
 const s=screen('app/_layout.tsx',{expose:'AuthGuard',exportName:'AuthGuard',props:{children:'Stack remains mounted'},modules:{
  '../src/components/AppFontGate':{AppFontGate:'AppFontGate'},
  '../src/store/auth':{useAuthStore:auth},
  '../src/store/reporter':{useReporterStore:{getState:()=>({restoreStartedCommand:()=>{restoreCalls++;throw Error('disk unavailable');}})}},
  '../src/api/uploads':{hasAuthenticatedSession:s=>s.status==='AUTHENTICATED'&&!!s.token},
  'expo-router':{useSegments:()=>segments,useRouter:()=>router},
  '@tanstack/react-query':{QueryClient:class{}},'expo-font':{},'expo-status-bar':{},'@expo-google-fonts/roboto':{},'react-native-gesture-handler':{},'../src/components/Toast':{Toast:'Toast'},
 }});
 s.render();await s.flush();
 assert.deepEqual(nav,['/(reporter)/home']);
 assert.equal(restoreCalls,0);
 s.unmount();
});
