const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const axios = require('axios');

// Unsigned synthetic JWTs only exercise continuity checks; the real server authenticates tokens.
const token = (sub, sid, generation = 1) => ['fixture', Buffer.from(JSON.stringify({ sub, sid, generation })).toString('base64url'), 'fixture'].join('.');
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
function harness(env = {}, platform = 'web') {
  const timers=[]; const calls=[]; const events=[]; let credentials;
  function login(sub='A', sid='session-A', generation=1) { credentials={access:token(sub,sid,generation),refresh:`fixture-${sid}-${generation}`}; }
  login();
  const modules=new Map();
  function load(relative) {
    if(modules.has(relative)) return modules.get(relative).exports;
    const module={exports:{}}; modules.set(relative,module);
    const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
    const context={module,exports:module.exports,process:{env:{...env}},setTimeout:callback=>{timers.push(callback);return timers.length;},require:name=>{
      if(name==='axios') return axios;
      if(name==='react-native') return {Platform:{select:options=>options[platform]??options.default}};
      if(name==='./problemDetails') return load('src/api/problemDetails.ts');
      if(name==='./mobileR4Contract') return load('src/api/mobileR4Contract.ts');
      throw new Error('Unexpected dependency '+name);
    }};
    vm.runInNewContext(js,context,{filename:relative}); return module.exports;
  }
  const client=load('src/api/client.ts');
  client.configureAuthBridge({getAccessToken:()=>credentials.access,getRefreshToken:()=>credentials.refresh,
    onRefreshStart:()=>events.push('refresh'),onTokenPair:pair=>{events.push('pair');credentials={access:pair.accessToken,refresh:pair.refreshToken};},
    onSessionEnded:()=>events.push('logout'),onPasswordChangeRequired:()=>events.push('password')});
  const ok=config=>({data:{ok:true},status:200,statusText:'OK',headers:{},config});
  const fail=(config,status,code)=>new axios.AxiosError('fixture failure',status?'ERR_BAD_RESPONSE':'ETIMEDOUT',config,{},status?{status,data:{code},headers:{'retry-after':'0'},config}:undefined);
  const record=config=>calls.push({url:config.url,method:config.method,body:config.data,auth:config.headers.get('Authorization'),key:config.headers.get('Idempotency-Key'),match:config.headers.get('If-Match')});
  async function until(predicate) {for(let i=0;i<60&&!predicate();i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(predicate(),'expected async boundary reached');}
  return {...client,calls,events,timers,login,logout(){credentials={access:null,refresh:null};},get credentials(){return credentials;},ok,fail,record,until};
}

test('R4 write gating leaves legacy and readback available, and dispatches prepared M03 on the configured host', async () => {
  const base = 'https://verified-r4.invalid/api/v1';
  const h = harness({ EXPO_PUBLIC_R4_VERIFIED_API_BASE_URL: base });
  h.apiClient.defaults.adapter = async config => { h.record(config); return h.ok(config); };
  const task = '/projects/fixture/crew-tasks/fixture';
  const batch = task + '/result-batches';
  const write = { roadguardR4Write: true, headers: { 'Idempotency-Key': 'r4-fixture' } };
  await h.apiClient.post('/reports', { evidence: [] });
  await h.apiClient.get(task + '/progress');
  await assert.rejects(h.apiClient.post(batch, {}, write), /mobile_r4_contract_unverified/);
  await assert.rejects(h.apiClient.post('/uploads', {}, write), /mobile_r4_contract_unverified/);
  assert.equal(h.calls.length, 2);
  const acceptance = { assignmentId: 'fixture', deviceId: 'fixture-device', preparationToken: 'fixture-ticket', preparedFiles: [] };
  const acceptConfig = { skipTransportRetry: true, headers: { ...write.headers, 'If-Match': '"v1"' } };
  h.apiClient.defaults.adapter = async config => { h.record(config); throw h.fail(config, 409, 'preparation_invalid'); };
  await assert.rejects(h.apiClient.post(task + '/accept', acceptance, acceptConfig),
    error => error.response?.status === 409 && error.response.data.code === 'preparation_invalid');
  assert.deepEqual(JSON.parse(h.calls.at(-1).body), acceptance);
  assert.equal(h.calls.at(-1).match, '"v1"');
  h.apiClient.defaults.adapter = async config => { h.record(config); return h.ok(config); };
  h.apiClient.defaults.baseURL = base;
  await assert.rejects(h.apiClient.post('https://other.invalid/uploads', {}, write), /mobile_r4_contract_unverified/);
  await h.apiClient.post(batch, { batchId: 'persisted' }, write);
  assert.equal(h.calls.length, 4);
  assert.equal(h.calls.at(-1).key, 'r4-fixture');
});

for(const outcome of ['success','failed-refresh','still-unauthorized'])test(`G01 notification auth_unauthorized ${outcome} is bounded and login can recover`,async()=>{
 const h=harness();let refreshed=false,refreshes=0;
 h.apiClient.defaults.adapter=async c=>{h.record(c);if(!refreshed||outcome==='still-unauthorized')throw h.fail(c,401,'auth_unauthorized');return h.ok(c);};
 h.bareClient.defaults.adapter=async c=>{refreshes++;if(outcome==='failed-refresh')throw h.fail(c,401,'refresh_token_invalid');
  refreshed=true;return {...h.ok(c),data:{accessToken:token('A','session-A',2),refreshToken:'fixture-rotated',user:{id:'A'}}};};
 const result=await h.apiClient.get('/notifications?limit=25').catch(e=>e);
 assert.equal(refreshes,1);assert.equal(h.timers.length,0);assert.equal(h.calls.length,outcome==='failed-refresh'?1:2);
 if(outcome==='success')assert.equal(result.status,200);else assert.ok(result instanceof axios.AxiosError);
 if(outcome==='failed-refresh')assert.ok(h.events.includes('logout'));
 h.login('B','session-B');h.apiClient.defaults.adapter=async c=>{h.record(c);return h.ok(c);};
 await h.apiClient.get('/notifications?limit=25');assert.equal(h.calls.at(-1).auth,`Bearer ${token('B','session-B')}`);
});

for(const [status,code] of [[403,'access_forbidden'],[422,'upload_validation_failed']])test(`G01 upload ${status} has no automatic refresh/retry`,async()=>{
 const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,status,code);};
 await assert.rejects(h.apiClient.post('/uploads',{fileName:'retained.jpg'},{headers:{'Idempotency-Key':'fixture-key'}}));
 assert.equal(h.calls.length,1);assert.equal(h.timers.length,0);assert.deepEqual(h.events,[]);
});

for(const failure of [503,undefined]) test(`POST ${failure??'timeout'} cannot retry A as B during backoff`,async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1)throw h.fail(c,failure);return h.ok(c);};
  const result=h.apiClient.post('/reports',{description:'fixture'},{headers:{'Idempotency-Key':'fixture-key'}}).catch(e=>e);
  await h.until(()=>h.timers.length===1);h.logout();h.login('B','session-B');h.timers.shift()();
  assert.ok(await result instanceof axios.AxiosError);assert.equal(h.calls.length,1);assert.deepEqual(h.events,[]);
});

for(const outcome of ['success','failure']) test(`old refresh ${outcome} cannot overwrite or logout new B`,async()=>{
  const h=harness(),gate=deferred();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,401,'token_expired');};
  h.bareClient.defaults.adapter=c=>gate.promise.then(()=>outcome==='success'?{...h.ok(c),data:{accessToken:token('A','session-A',2),refreshToken:'fixture-rotated',user:{id:'A'}}}:Promise.reject(h.fail(c,401,'refresh_token_invalid')));
  const result=h.apiClient.get('/me').catch(e=>e);await h.until(()=>h.events.includes('refresh'));
  h.logout();h.login('B','session-B');gate.resolve();await result;
  assert.equal(h.credentials.access,token('B','session-B'));assert.deepEqual(h.events,['refresh']);assert.equal(h.calls.length,1);
});

test('same session refresh is single flight and preserves keyed POST body/preconditions',async()=>{
  const h=harness();let refreshes=0;
  h.apiClient.defaults.adapter=async c=>{h.record(c);if(c.headers.get('Authorization')===`Bearer ${token('A','session-A')}`)throw h.fail(c,401,'token_expired');return h.ok(c);};
  h.bareClient.defaults.adapter=async c=>{refreshes++;return {...h.ok(c),data:{accessToken:token('A','session-A',2),refreshToken:'fixture-rotated',user:{id:'A'}}};};
  const body={description:'fixture',evidence:[{fileId:'fixture-file',fileVersion:'fixture-version'}]};
  await Promise.all([h.apiClient.post('/reports',body,{headers:{'Idempotency-Key':'fixture-key','If-Match':'"fixture-version"'}}),h.apiClient.get('/me')]);
  assert.equal(refreshes,1);assert.equal(h.calls.length,4);assert.deepEqual(h.events,['refresh','pair']);
  const writes=h.calls.filter(c=>c.method==='post');assert.equal(writes[0].body,writes[1].body);assert.equal(writes[0].key,writes[1].key);assert.equal(writes[1].match,'"fixture-version"');assert.equal(writes[1].auth,`Bearer ${token('A','session-A',2)}`);
});

for(const [status,code] of [[401,'auth_session_revoked'],[401,'token_expired'],[403,'auth_password_change_required']]) test(`old ${status}/${code} has no new-session effects`,async()=>{
  const h=harness(),gate=deferred();h.apiClient.defaults.adapter=async c=>{h.record(c);await gate.promise;throw h.fail(c,status,code);};
  const result=h.apiClient.get('/me').catch(e=>e);await h.until(()=>h.calls.length===1);h.login('B','session-B');gate.resolve();await result;
  assert.deepEqual(h.events,[]);assert.equal(h.calls.length,1);
});

test('new login by same actor is a different session and cannot inherit retry',async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1)throw h.fail(c,503);return h.ok(c);};
  const result=h.apiClient.get('/me').catch(e=>e);await h.until(()=>h.timers.length===1);h.login('A','new-session-A');h.timers.shift()();await result;assert.equal(h.calls.length,1);
});

for(const url of ['/reports','/uncontracted-command']) test(`POST without proven idempotency is not automatically replayed: ${url}`,async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,503);};
  const result=h.apiClient.post(url,{fixture:true},url==='/reports'?{}:{headers:{'Idempotency-Key':'fixture-key'}}).catch(e=>e);
  await h.until(()=>h.calls.length===1);await new Promise(resolve=>setImmediate(resolve));
  // Drain a buggy backoff too, so RED fails rather than hanging.
  while(h.timers.length){h.timers.shift()();await new Promise(resolve=>setImmediate(resolve));}
  await result;assert.equal(h.calls.length,1);assert.deepEqual(h.events,[]);
});

for(const [role,url] of [['REPORTER','/reports'],['REPAIR_CREW','/field-tasks'],['DRONE_OPERATOR','/survey-tasks']]) test(`${role} GET retry retains its session`,async()=>{
  const h=harness();h.login(role,`session-${role}`);h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1)throw h.fail(c,503);return h.ok(c);};
  const result=h.apiClient.get(url);await h.until(()=>h.timers.length===1);h.timers.shift()();await result;
  assert.equal(h.calls.length,2);assert.deepEqual(h.calls[0],h.calls[1]);assert.deepEqual(h.events,[]);
});

test('logout keeps explicitly captured A bearer instead of injecting live B',async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);return h.ok(c);};const captured=h.credentials.access;h.logout();const request=h.apiClient.post('/auth/logout',null,{headers:{Authorization:`Bearer ${captured}`,'Idempotency-Key':'fixture-key'}});h.login('B','session-B');
  await request;assert.equal(h.calls[0].auth,`Bearer ${captured}`);assert.deepEqual(h.events,[]);
});

test('request binds A synchronously before immediate login B and drops late success',async()=>{
  const h=harness(),gate=deferred();h.apiClient.defaults.adapter=async c=>{h.record(c);await gate.promise;return h.ok(c);};
  const result=h.apiClient.get('/me').catch(e=>e);h.login('B','session-B');gate.resolve();
  assert.equal((await result).code,'auth_session_changed');assert.equal(h.calls[0].auth,`Bearer ${token('A','session-A')}`);
});

for(const role of ['REPAIR_CREW','DRONE_OPERATOR']) test(`${role} unsafe command refreshes session but does not replay`,async()=>{
  const h=harness();h.login(role,`session-${role}`);h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,401,'token_expired');};
  h.bareClient.defaults.adapter=async c=>({...h.ok(c),data:{accessToken:token(role,`session-${role}`,2),refreshToken:'fixture-rotated',user:{id:role}}});
  const result=await h.apiClient.post('/uncontracted-command',{fixture:true}).catch(e=>e);
  assert.ok(result instanceof axios.AxiosError);assert.equal(h.calls.length,1);assert.deepEqual(h.events,['refresh','pair']);
  assert.equal(h.credentials.access,token(role,`session-${role}`,2));
});

test('keyed POST transport replay preserves body, key and If-Match',async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1)throw h.fail(c,503);return h.ok(c);};
  const result=h.apiClient.post('/reports/fixture/supplements',{fixture:['unchanged']},{headers:{'Idempotency-Key':'fixture-key','If-Match':'"v1"'}});
  await h.until(()=>h.timers.length===1);h.timers.shift()();await result;assert.deepEqual(h.calls[0],h.calls[1]);
});

test('old refresh cannot share or clear new session refresh flight',async()=>{
  const h=harness(),old=deferred(),next=deferred();let count=0;
  h.bareClient.defaults.adapter=async c=>{count++;const isA=JSON.parse(c.data).refreshToken.includes('session-A');await(isA?old.promise:next.promise);return {...h.ok(c),data:{accessToken:token(isA?'A':'B',isA?'session-A':'session-B',2),refreshToken:'fixture-rotated',user:{id:isA?'A':'B'}}};};
  const a=h.refreshAccessToken();h.login('B','session-B');const b=h.refreshAccessToken();
  await h.until(()=>count===2);old.resolve();assert.equal(await a,null);
  const b2=h.refreshAccessToken();await new Promise(resolve=>setImmediate(resolve));assert.equal(count,2);
  next.resolve();assert.equal(await b,token('B','session-B',2));assert.equal(await b2,token('B','session-B',2));assert.deepEqual(h.events,['refresh','refresh','pair']);
});

test('late 401 from old A token uses already rotated same-session token without refreshing again',async()=>{
  const h=harness(),gate=deferred();h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1){await gate.promise;throw h.fail(c,401,'token_expired');}return h.ok(c);};
  const result=h.apiClient.get('/me');await h.until(()=>h.calls.length===1);h.login('A','session-A',2);gate.resolve();await result;
  assert.equal(h.calls.length,2);assert.equal(h.calls[1].auth,`Bearer ${token('A','session-A',2)}`);assert.deepEqual(h.events,[]);
});

test('guest request does not gain bearer after login in backoff',async()=>{
  const h=harness();h.logout();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,503);};
  const result=h.apiClient.get('/public-fixture').catch(e=>e);await h.until(()=>h.timers.length===1);h.login();h.timers.shift()();assert.equal((await result).code,'auth_session_changed');assert.equal(h.calls.length,1);
});

test('malformed JWT cannot issue authenticated request or trigger logout',async()=>{
  const h=harness();h.credentials.access='invalid-fixture';h.apiClient.defaults.adapter=async c=>{h.record(c);return h.ok(c);};
  const result=await h.apiClient.get('/me').catch(e=>e);assert.equal(result.code,'auth_session_changed');assert.equal(h.calls.length,0);assert.deepEqual(h.events,[]);
});

test('cancelled command is never automatically replayed',async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);throw new axios.CanceledError('fixture cancel',c);};
  await h.apiClient.post('/reports',{fixture:true},{headers:{'Idempotency-Key':'fixture-key'}}).catch(()=>{});assert.equal(h.calls.length,1);assert.equal(h.timers.length,0);
});

test('bare Auth login stays independent of authenticated interceptor and retries',async()=>{
  const h=harness();h.bareClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,503);};
  await h.bareClient.post('/auth/android/login',{fixture:true}).catch(()=>{});assert.equal(h.calls.length,1);assert.equal(h.calls[0].auth,undefined);assert.equal(h.timers.length,0);assert.deepEqual(h.events,[]);
});

for(const action of ['accept','reject','start']) test(`Crew ${action} resumes after token refresh with immutable command`,async()=>{
  const h=harness();h.login('CREW','crew-session');
  h.apiClient.defaults.adapter=async c=>{h.record(c);if(h.calls.length===1)throw h.fail(c,401,'token_expired');return h.ok(c);};
  h.bareClient.defaults.adapter=async c=>({...h.ok(c),data:{accessToken:token('CREW','crew-session',2),refreshToken:'fixture-rotated',user:{id:'CREW'}}});
  const url=`/projects/72f84201-c001-4000-8000-000000000001/field-inspection-tasks/837f8fd7-755a-4694-b49e-bcfe191801f8/${action}`;
  await h.apiClient.post(url,{reason:'fixture',originId:'fixture-origin'},{headers:{'Idempotency-Key':'fixture-key','If-Match':'"AAAAAAACA0Q="'}});
  assert.equal(h.calls.length,2);assert.equal(h.calls[0].url,h.calls[1].url);
  for(const k of ['body','key','match'])assert.equal(h.calls[0][k],h.calls[1][k]);
  assert.equal(h.calls[1].auth,`Bearer ${token('CREW','crew-session',2)}`);
});

for(const headers of [{},{'Idempotency-Key':'fixture-key'},{'If-Match':'"AAAAAAACA0Q="'}]) test(`Crew refresh never replays incomplete command headers ${JSON.stringify(headers)}`,async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,401,'token_expired');};
  h.bareClient.defaults.adapter=async c=>({...h.ok(c),data:{accessToken:token('A','session-A',2),refreshToken:'fixture-rotated',user:{id:'A'}}});
  await h.apiClient.post('/projects/72f84201-c001-4000-8000-000000000001/field-inspection-tasks/837f8fd7-755a-4694-b49e-bcfe191801f8/accept',{reason:'fixture'},{headers}).catch(()=>{});
  assert.equal(h.calls.length,1);
});

test('Crew token refresh cannot replay into another login',async()=>{
  const h=harness(),gate=deferred();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,401,'token_expired');};
  h.bareClient.defaults.adapter=async c=>{await gate.promise;return {...h.ok(c),data:{accessToken:token('A','session-A',2),refreshToken:'fixture-rotated',user:{id:'A'}}};};
  const request=h.apiClient.post('/projects/72f84201-c001-4000-8000-000000000001/field-inspection-tasks/837f8fd7-755a-4694-b49e-bcfe191801f8/accept',{reason:'fixture'},{headers:{'Idempotency-Key':'fixture-key','If-Match':'"AAAAAAACA0Q="'}}).catch(e=>e);
  await h.until(()=>h.events.includes('refresh'));h.login('B','session-B');gate.resolve();
  assert.equal((await request).code,'auth_session_changed');assert.equal(h.calls.length,1);
});

test('Crew ambiguous transport failure remains with command journal',async()=>{
  const h=harness();h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,503);};
  await h.apiClient.post('/projects/72f84201-c001-4000-8000-000000000001/field-inspection-tasks/837f8fd7-755a-4694-b49e-bcfe191801f8/accept',{reason:'fixture'},{headers:{'Idempotency-Key':'fixture-key','If-Match':'"AAAAAAACA0Q="'}}).catch(()=>{});
  assert.equal(h.calls.length,1);assert.equal(h.timers.length,0);
});

test('durable refresh transport timeout never logs out or sends an unkeyed fallback',async()=>{
 const h=harness();h.configureAuthBridge({rotateCredentials:async()=>{throw h.fail({},undefined);}});
 h.apiClient.defaults.adapter=async c=>{h.record(c);throw h.fail(c,401,'token_expired');};
 h.bareClient.defaults.adapter=async c=>{throw Error('unkeyed fallback forbidden');};
 await h.apiClient.get('/me').catch(()=>{});
 assert.deepEqual(h.events,['refresh']);assert.equal(h.calls.length,1);
});
test('durable refresh definitive rejection ends only the current session',async()=>{
 const h=harness();h.configureAuthBridge({rotateCredentials:async()=>{throw h.fail({},401,'refresh_token_invalid');}});
 h.apiClient.defaults.adapter=async c=>{throw h.fail(c,401,'token_expired');};
 await h.apiClient.get('/me').catch(()=>{});assert.deepEqual(h.events,['refresh','logout']);
});

test('resolveApiBaseUrl supports full HTTPS release URL without breaking local fallbacks',()=>{
  const ubuntu=harness({
    EXPO_PUBLIC_API_BASE_URL:'https://roadguardsystem.tail79aea8.ts.net/api/v1/',
    EXPO_PUBLIC_API_HOST:'127.0.0.1',
    EXPO_PUBLIC_API_PORT:'18181',
  },'android');
  assert.equal(ubuntu.API_BASE_URL,'https://roadguardsystem.tail79aea8.ts.net/api/v1');
  assert.equal(ubuntu.apiClient.defaults.baseURL,'https://roadguardsystem.tail79aea8.ts.net/api/v1');
  assert.equal(ubuntu.bareClient.defaults.baseURL,'https://roadguardsystem.tail79aea8.ts.net/api/v1');
  assert.match(ubuntu.API_BASE_URL,/^https?:\/\/[^@?#\s]+$/);

  const localHost=harness({EXPO_PUBLIC_API_HOST:'127.0.0.1',EXPO_PUBLIC_API_PORT:'18181'},'android');
  assert.equal(localHost.API_BASE_URL,'http://127.0.0.1:18181/api/v1');

  const androidDefault=harness({},'android');
  assert.equal(androidDefault.API_BASE_URL,'http://10.0.2.2:18081/api/v1');

  const webDefault=harness({},'web');
  assert.equal(webDefault.API_BASE_URL,'http://localhost:18081/api/v1');

  for(const bad of ['ftp://roadguardsystem.tail79aea8.ts.net/api/v1','https://user:pass@roadguardsystem.tail79aea8.ts.net/api/v1','https://roadguardsystem.tail79aea8.ts.net/api/v1?x=1','https://roadguardsystem.tail79aea8.ts.net/api/v1#frag']){
    assert.throws(()=>harness({EXPO_PUBLIC_API_BASE_URL:bad},'android'),/EXPO_PUBLIC_API_BASE_URL/);
  }
});
