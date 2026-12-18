// Executes shipped TSX handlers/effects and real Reporter stores. This is a hook
// harness, NOT a React renderer, native permission provider, or Android E2E.
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const prefix = fs.readFileSync(path.join(__dirname, '../t01.test.cjs'), 'utf8').split("test('restored user")[0];
const harness = new Function('require', '__dirname', prefix + '\nreturn harness;')(require, path.join(__dirname, '..'));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };

function otpIntent({ intentId = 'fixture-intent', expirySeconds = 600, cooldownSeconds = 0, now = Date.now() } = {}) {
  const expiresAtMs = now + expirySeconds * 1000;
  return {
    intentId, expiresAt: new Date(expiresAtMs).toISOString(), expiresAtMs,
    resendAtMs: now + cooldownSeconds * 1000, resendAfterSeconds: cooldownSeconds,
  };
}

function otpParams(options) {
  const { intentId, expiresAt, expiresAtMs, resendAtMs } = otpIntent(options);
  return { intentId, expiresAt, expiresAtMs: String(expiresAtMs), resendAtMs: String(resendAtMs), email: 'fixture@example.test' };
}

const offlineNoticeCode = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/components/crew/CrewOfflineNotice.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;

const photoLocationCode = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/api/photoLocation.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function screen(file, options = {}) {
  let cursor = 0, tree, dirty = false, alive = true;
  const slots = [], effects = [], nav = [], focus = [];
  const changed = (a,b) => !a || !b || a.length !== b.length || a.some((v,i) => !Object.is(v,b[i]));
  const react = {
    createElement: (type,props,...children) => ({type,props:{...props,children}}),
    useState: initial => { const i=cursor++; if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;
      return [slots[i], next => { const value=typeof next==='function'?next(slots[i]):next; if(!Object.is(value,slots[i])){slots[i]=value;dirty=true;} }]; },
    useRef: value => { const i=cursor++; if(!(i in slots))slots[i]={current:value}; return slots[i]; },
    useCallback: (fn,deps) => { const i=cursor++; if(!slots[i]||changed(slots[i].deps,deps))slots[i]={deps,fn}; return slots[i].fn; },
    useMemo: (fn,deps) => { const i=cursor++; if(!slots[i]||changed(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value; },
    useEffect: (fn,deps) => { const i=cursor++; if(!slots[i]||changed(slots[i].deps,deps)){
      const old=slots[i]; slots[i]={deps,cleanup:old?.cleanup}; effects.push(()=>{old?.cleanup?.(); slots[i].cleanup=fn();}); } },
    useSyncExternalStore: (subscribe, getSnapshot) => {
      const snapshot = getSnapshot();
      react.useEffect(() => subscribe(() => { dirty = true; }), [subscribe]);
      return snapshot;
    },
  };
  let mediaRuntime;
  const h = options.harness ?? harness({rows:options.rows, modules:{react, 'expo-location':options.gps??{getForegroundPermissionsAsync:async()=>({status:'denied'}),requestForegroundPermissionsAsync:async()=>({status:'denied'})}, 'expo-file-system':{File:class{constructor(uri){this.uri=uri;}async arrayBuffer(){return (mediaRuntime?.files.get(this.uri)??Uint8Array.from([1,2,3])).buffer;}}}}});
  h.transport.getFileMetadata=async()=>{h.calls.push(['metadata']);const row=[...h.rows.values()].find(r=>r.uri_local&&mediaRuntime?.files.has(r.uri_local));const bytes=row?mediaRuntime.files.get(row.uri_local):Uint8Array.from([1,2,3]);return {id:'file',status:'VERIFIED',version:'fv',checksumSha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length};};
  const authMethods = {
    logout: () => h.logout(),
    login: (user,pair) => h.changeAuth({status:'AUTHENTICATED',user,token:pair.accessToken}),
    beginOtp: () => h.changeAuth({...h.getAuth(),status:'OTP_PENDING'}),
    markOtpVerified: () => h.changeAuth({...h.getAuth(),status:'VERIFIED_NEEDS_LOGIN'}),
    beginForcedPasswordChange() {},
  };
  const auth = Object.assign(selector=>selector({...h.getAuth(),...authMethods}), {getState:()=>({...h.getAuth(),...authMethods}),subscribe:h.subscribe});
  const params = options.params ?? { ...otpParams(), reportId: 'fixture-report' };
  if (file.endsWith('/report-supplement.tsx')) {
    h.api.getReporterProgressReal ??= async reportId => ({ reportId, supplementRequest: null, items: [], completed: 0, total: 0, complete: false });
  }
  const seedOtp = async fixture => {
    const { submitRegistration, getRegistrationRecovery, endRegistrationOtp } = h.load('src/api/reporterRegistrationRecovery.ts');
    const old = getRegistrationRecovery();
    if (old.kind === 'confirmed') endRegistrationOtp(old);
    const { intentId, email, expiresAt, expiresAtMs, resendAtMs } = fixture;
    await submitRegistration(async () => ({ intentId, expiresAt, expiresAtMs: Number(expiresAtMs), resendAtMs: Number(resendAtMs) }),
      { email, password: 'fixture-only', displayName: 'Fixture', reporterType: 'CITIZEN' });
  };
  const reporter = h.load('src/store/reporter.ts');
  const uploads = h.load('src/store/uploads.ts');
  const native = {Keyboard:{dismiss(){},isVisible:()=>false,addListener:()=>({remove(){}})},Platform:{OS:'android',select:o=>o.default},StyleSheet:{create:o=>o},Alert:{alert:options.alert??(()=>{})}};
  for(const name of ['Text','View','Image','Pressable','TextInput','Modal','ScrollView','FlatList','KeyboardAvoidingView','ActivityIndicator'])native[name]=name;
  const gps = options.gps ?? {getForegroundPermissionsAsync:async()=>({status:'denied'}),requestForegroundPermissionsAsync:async()=>({status:'denied'}),Accuracy:{High:1,Balanced:1}};
  const appStateListeners = new Set();
  const AppState = {currentState:'active',addEventListener:(_, fn)=>{appStateListeners.add(fn);return {remove:()=>appStateListeners.delete(fn)};}};
  const queryClient = { invalidateQueries: async () => {} };
  const modules = {
    '@tanstack/react-query': { useQueryClient: () => queryClient },
    react, 'react-native':{...native,AppState,useWindowDimensions:()=>({width:411,height:891,scale:1,fontScale:1})}, 'expo-status-bar':{StatusBar:'StatusBar'},
    'expo-router':{useRouter:()=>({push:p=>nav.push(p),replace:p=>nav.push(p),setParams:p=>Object.assign(params,p)}),useLocalSearchParams:()=>params,
      useFocusEffect:fn=>react.useEffect(()=>{const cleanup=fn();focus.push(cleanup);return cleanup;},[fn])},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}, '@expo/vector-icons':{MaterialIcons:'MaterialIcons'},
    'expo-camera':{CameraView:'CameraView',useCameraPermissions:()=>[{granted:true},async()=>({granted:true})]},
    'expo-document-picker':{getDocumentAsync:options.pick ?? (async()=>({canceled:true}))},
    'expo-image-picker':{requestCameraPermissionsAsync:async()=>({granted:true}),requestMediaLibraryPermissionsAsync:async()=>({granted:true}),launchCameraAsync:options.camera??(async()=>({canceled:true})),launchImageLibraryAsync:options.library??(async()=>({canceled:true}))},
    'expo-location':gps,
    'expo-file-system':{File:class{async arrayBuffer(){return Uint8Array.from([1,2,3]).buffer;}}},
  };
  const module = {exports:{}};
  const factoryModules = {};
  let localMedia;
  const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8')+(options.expose?'\nexport { '+options.expose+' };':''),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,React:react,Date,setTimeout,clearTimeout,setInterval,clearInterval,AbortController,Uint8Array,...options.timers,require:name=>{
    if(options.moduleFactories?.[name])return factoryModules[name]??=(options.moduleFactories[name]({react,modules}));
    if(options.modules?.[name]) {
      if(name.endsWith('/api/droneB6Api')) return {...h.load('src/api/droneB6Api.ts'), ...options.modules[name]};
      if(name.endsWith('/api/crewOfflineJournal')) {
        const {sameOfflinePartition,fastTrackExpiryCheckpoint}=h.load('src/api/crewOfflineJournal.ts');
        return {sameOfflinePartition,fastTrackExpiryCheckpoint,subscribeOfflineJournal:()=>()=>{},...options.modules[name]};
      }
      return options.modules[name];
    }
    if(modules[name])return modules[name];
    if(name.endsWith('/api/photoLocation')) {
      const loaded={exports:{}};
      vm.runInNewContext(photoLocationCode,{module:loaded,exports:loaded.exports,Date,setTimeout,clearTimeout,...options.timers,
        require:n=>n==='../types/position'?h.load('src/types/position.ts'):options.modules?.[n]??modules[n]});
      return factoryModules[name]=loaded.exports;
    }
    // Execute the shipped shared deadline hook with this screen's React/native clock boundaries.
    if(name.endsWith('/hooks/useAuthCooldown')) {
      const loaded={exports:{}};
      const source=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../src/hooks/useAuthCooldown.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
      vm.runInNewContext(source,{module:loaded,exports:loaded.exports,Date,setInterval,clearInterval,...options.timers,require:n=>{
        if(n==='react')return react;
        if(n==='react-native')return options.modules?.[n]??factoryModules[n]??modules[n];
        if(n==='../api/client')return{bareClient:h.client};
        return h.load('src/api/authRateLimit.ts');
      }});
      return factoryModules[name]=loaded.exports;
    }
    // Use the real R4 TSX module rather than guessing the .ts suffix.
    // Only native image assets and platform hooks cross the test boundary.
    if (/\/(?:DroneMotion|DroneSheet|DroneR4Art|ReporterR4Art|CrewR4Art|TerrainHomeHero|OverviewRoadImage)$/.test(name)) {
      const base = path.resolve(__dirname, '../..', path.dirname(file), name);
      const component = fs.existsSync(base+'.tsx') ? base+'.tsx' : base+'.ts';
      const loaded = {exports:{}};
      const source = ts.transpileModule(fs.readFileSync(component,'utf8'), {compilerOptions:{
        module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.React, esModuleInterop:true,
      }}).outputText;
      vm.runInNewContext(source,{module:loaded,exports:loaded.exports,React:react,require:n=>{
        if (/\.png$/.test(n)) return 0;
        if (n.endsWith('/design-tokens')) return h.load('src/design-tokens.ts');
        if (n==='react-native') return {useColorScheme:()=> 'light',...modules[n]};
        return modules[n];
      }});
      return factoryModules[name]=loaded.exports;
    }
    if(name.endsWith('/DisplayCodeText')) {
      const loaded={exports:{}};
      const source=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../src/components/DisplayCodeText.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
      vm.runInNewContext(source,{module:loaded,exports:loaded.exports,React:react,require:n=>modules[n]});
      return factoryModules[name]=loaded.exports;
    }
    if(name.endsWith('/api/reporterLocalMedia'))return (localMedia??=(mediaRuntime=require('./reporter-media.cjs').mediaRuntime({autoSources:true})).load());
    if(name.endsWith('/store/reporter'))return reporter;
    if(name.endsWith('/store/uploads'))return uploads;
    if(name.endsWith('/store/auth'))return{useAuthStore:auth,buildUserFromActor:(actor,email,must)=>({...actor,role_code:actor.role_code??'REPORTER',phone_or_email:email,must_change_password:!!must})};
    if(name.endsWith('/api/client'))return{bareClient:h.client};
    if(name.endsWith('/api/authApi'))return{loginReal:options.login??(async()=>{throw Error('fixture not configured');}),extractProblemCode:e=>e?.code??'unknown'};
    if(name.endsWith('/api/reporterApi')) {
      const api = {...h.api,...options.api,extractProblemCode:e=>e?.code??'unknown'};
      if (file.endsWith('/report-supplement.tsx')) {
        const read = api.getOwnReportReal;
        api.getOwnReportReal = async (...args) => {
          const result = await read(...args);
          return {...result, report: { routingStatus: 'UNASSIGNED', ...result.report }};
        };
      }
      return api;
    }
    if(name.endsWith('/api/reporterEvidencePreview'))return{openPrivateReportPreview:options.api?.openPrivateReportPreview};
    if(name.endsWith('/utils/crewEvidencePreviewTrace'))return{createCrewEvidencePreviewTrace:()=>undefined};
    if(name.endsWith('/api/idempotency'))return {getOrCreateCommandKey:()=> 'fixture-command-key',clearCommandKey(){}};
    if (name.endsWith('/reporter/ReporterCameraModal')) {
      const loaded = { exports: {} };
      const component = fs.readFileSync(path.resolve(__dirname, '../../src/components/reporter/ReporterCameraModal.tsx'), 'utf8');
      const code = ts.transpileModule(component, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
      vm.runInNewContext(code, { module: loaded, exports: loaded.exports, React: react, require: n =>
        n.endsWith('/design-tokens') ? h.load('src/design-tokens.ts') : modules[n] });
      return factoryModules[name] = loaded.exports;
    }
    if(name.endsWith('/reporter/ReporterPhotoViewer'))return{ReporterPhotoViewer:'ReporterPhotoViewer'};
    if(name.endsWith('/reporter/ReporterReportThumbnail'))return{ReporterReportThumbnail:'ReporterReportThumbnail'};
    if(name==='./MapControlsBelow')return{MapControlsBelow:'MapControlsBelow'};
    if(name.endsWith('/reporter/PhotoUploadStatus'))return{PhotoUploadStatus:'PhotoUploadStatus'};
    if(name.endsWith('/reporter/PhotoDetails'))return{PhotoDetails:'PhotoDetails'};
    if(name.endsWith('/components/ReporterHeader'))return{ReporterHeader:'ReporterHeader'};
    if((name.endsWith('/components/AuthNotice')||name==='./AuthNotice'))return{AuthNotice:'AuthNotice'};
    if(name.endsWith('/components/AnimatedPressable'))return{AnimatedPressable:'AnimatedPressable'};
    if(name.endsWith('/components/UploadShimmer'))return{UploadShimmer:'UploadShimmer'};
    if(name.endsWith('/components/OperatorLocalTasks'))return{OperatorLocalTasks:'OperatorLocalTasks'};
    if(name.endsWith('/components/LocalSavedDrafts'))return{LocalSavedDrafts:'LocalSavedDrafts'};
    if(name.endsWith('/components/ReporterPasswordReset'))return{ReporterPasswordReset:'ReporterPasswordReset'};
    if(name.endsWith('/drone/OperatorSubmittedVideos'))return{OperatorSubmittedVideos:'OperatorSubmittedVideos'};
    if(name.endsWith('/components/CrewTaskStatus'))return{CrewTaskStatus:'CrewTaskStatus',crewTaskStatusStyle:()=>({foreground:'#1D4ED8'})};
    if(name.endsWith('/drone/DroneUploadRecoveryList'))return{DroneUploadRecoveryList:'DroneUploadRecoveryList'};
    if(name.endsWith('/drone/DroneB6ClipPreview'))return{DroneB6ClipPreview:'DroneB6ClipPreview'};
    if(name.endsWith('/drone/OperatorLocalFiles'))return{OperatorLocalFiles:'OperatorLocalFiles'};
    if(name.endsWith('/crew/CrewFastTrackEligibility'))return{CrewFastTrackEligibility:'CrewFastTrackEligibility'};
    if(name.endsWith('/crew/CrewFastTrackMeasurementGuide'))return{CrewFastTrackMeasurementGuide:'CrewFastTrackMeasurementGuide',useFastTrackMeasurementPolicy:()=>({view:null,state:'error',read:async()=>{}}),verifiedMeasurementPolicyRules:view=>view?.rules??null};
    // Screen handler tests keep motion as a transparent native-control boundary.
    // CrewMotion itself is exercised with a Reanimated mock in crew-home-motion.
    if(name.endsWith('/crew/CrewMotion')||name==='./CrewMotion')return{CrewPressable:'Pressable',CrewContentTransition:'CrewContentTransition',useCrewReducedMotion:()=>true};
    if(name.endsWith('/crew/CrewRepairFacts'))return{CrewRepairFacts:'CrewRepairFacts'};
    if(name.endsWith('/CrewChainageCard'))return{CrewChainageCard:'CrewChainageCard',CrewChainageNotice:'CrewChainageNotice'};
    if(name.endsWith('/crew/CrewRepairExecutionReadback'))return{CrewRepairExecutionReadback:'CrewRepairExecutionReadback'};
    if (name.endsWith('/CrewOfflineNotice')) {
      const loaded = { exports: {} };
      vm.runInNewContext(offlineNoticeCode, { module: loaded, exports: loaded.exports, require: n =>
        n.endsWith('/design-tokens') ? h.load('src/design-tokens.ts') : modules[n] });
      return factoryModules[name] = loaded.exports;
    }
    if(name.endsWith('/crew/CrewOfflinePreparation'))return{CrewOfflinePreparation:'CrewOfflinePreparation'};
    if(name.endsWith('/crew/CrewTechnicalDetails')||name==='./CrewTechnicalDetails')return{CrewTechnicalDetails:'CrewTechnicalDetails'};
    if(name.endsWith('/crew/CrewLateClaimPanel')||name==='./CrewLateClaimPanel')return{CrewLateClaimPanel:'CrewLateClaimPanel'};
    if(name.endsWith('/crew/CrewOfflineFieldTask'))return{CrewOfflineFieldTask:'CrewOfflineFieldTask'};
    if(name.endsWith('/hooks/useCrewFieldTaskRecovery'))return{useCrewFieldTaskRecovery:()=>({items:[],failed:false})};
    // Photo metadata modal has its own behavior tests in crew-photo-gps.
    if(name.endsWith('/crew/CrewPhotoInfo'))return{CrewPhotoInfo:'CrewPhotoInfo'};
    if(name.endsWith('/components/Button')||name.endsWith('/components/reporter/Button'))return{Button:'Button'};
    if(name.endsWith('/components/InputField'))return{InputField:'InputField'};
    // Login presentation has its own native-field/motion tests below this boundary.
    if(name.endsWith('/login/CinematicLoginField'))return{CinematicLoginField:'InputField'};
    if(name.endsWith('/login/LoginMotion'))return{LoginMotionView:'View',useLoginMotion:()=>({background:{},brand:{},form:{}})};
    if(name.endsWith('/components/SafeAreaScreen'))return{SafeAreaScreen:'SafeAreaScreen'};
    if(/\.(png|jpg)$/.test(name))return 0;
    return h.load(path.relative(path.resolve(__dirname,'../..'),path.resolve(path.dirname(path.resolve(__dirname,'../..',file)),name))+'.ts');
  }},{filename:file});
  const render = () => { if(!alive)throw Error('unmounted');cursor=0;dirty=false;tree=module.exports[options.exportName??'default'](options.props??{});while(effects.length)effects.shift()(); };
  const walk = n => {
    if (!n) return [];
    if (Array.isArray(n)) return n.flatMap(walk);
    if (typeof n !== 'object') return [];
    if (n.type === 'FlatList') {
      const {data,renderItem,ListHeaderComponent,ListFooterComponent}=n.props;
      return [n,...walk(ListHeaderComponent),...data.flatMap((item,index)=>walk(renderItem({item,index}))),...walk(ListFooterComponent)];
    }
    if (n.type === 'ReporterReportThumbnail') return [n,...walk(n.props.fallback)];
    if (Object.values(factoryModules).some(m => (m.CrewOfflineNotice && m.CrewOfflineNotice === n.type) || (m.DisplayCodeText && m.DisplayCodeText === n.type) || (m.ReporterCameraModal && m.ReporterCameraModal === n.type) || (m.OverviewRoadImage && m.OverviewRoadImage === n.type)))
      return [n, ...walk(n.type(n.props))];
    return [n, ...walk(n.type === 'SafeAreaScreen' ? n.props?.header : null), ...walk(n.props?.children)];
  };
  const nodes = () => walk(tree);
  const initialOtp = file.endsWith('/otp-verify.tsx') && !options.harness && !options.unconfirmedOtp && params.expiresAt ? seedOtp(params) : null;
  const flush = async () => { await initialOtp; for(let i=0;i<12;i++){await new Promise(r=>setImmediate(r));if(dirty)render();} };
  const find = predicate => { const found=nodes().find(predicate);if(!found)throw Error('UI node not found: '+file);return found; };
  const input = (label,value) => {find(n=>n.type==='InputField'&&n.props.label===label).props.onChangeText(value);render();};
  const press = title => find(n=>n.type==='Button'&&n.props.title===title).props.onPress();
  const tap = id => find(n=>n.props?.testID===id).props.onPress();
  const unmount = () => {alive=false;for(const slot of slots)slot?.cleanup?.();};
  const appState = value => { AppState.currentState=value; appStateListeners.forEach(fn=>fn(value)); };
  return {h,reporter,uploads,render,flush,nodes,input,press,tap,nav,seedOtp,appState,blur:()=>focus.forEach(fn=>fn?.()),unmount,slots};
}
module.exports={screen,harness,deferred,otpIntent,otpParams};

// New Reporter acquisition policy: exercise the shipped camera handler, not a picker.
async function capturePhoto(s,uri='file://cache/a.jpg',takePicture){
 s.render();
 if(!s.nodes().some(n=>n.type==='Modal'&&n.props.visible)) {
   s.nodes().find(n=>n.props?.testID==='add-photo')?.props.onPress();
   s.render();
 }
 const camera=s.nodes().find(n=>n.type==='CameraView');
 if(!camera)throw Error('camera control missing');
 camera.props.ref.current={takePictureAsync:takePicture??(async()=>({uri}))};camera.props.onCameraReady();s.render();
 return s.tap('camera-shutter');
}
module.exports.capturePhoto=capturePhoto;

async function seedLegacyDraft(h,input){
 const context=h.load('src/store/uploads.ts').reporterContext();
 const draft={id:'legacy-fixture',commandKey:'legacy-fixture-key',ownerId:context.ownerId,provenance:{environment:context.environment,session:context.storageSession},submitRequested:false,...input};
 h.rows.set(context.draftStorageKey??`reporter-pending-v3:${context.partition}`,{payload:JSON.stringify(draft)});
 return h.load('src/store/reporter.ts').useReporterStore.getState().restorePendingDraft();
}
module.exports.seedLegacyDraft=seedLegacyDraft;
