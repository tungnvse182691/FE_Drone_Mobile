const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const texts=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const identity={actor:'crew',scope:'current',environment:'api',role:'REPAIR_CREW'};
function panel(section,records=[],current=()=>true,options={}){return screen('src/components/crew/CrewOfflinePanel.tsx',{exportName:'CrewOfflinePanel',props:options.props??{identity,section},modules:{
 '../Card':{Card:'Card'},'../Button':{Button:'Button'},'../../api/crewOfflineDevice':{inspectOfflineDevice:async()=>({capability:{apiLevel:34,...options.capability}})},
 '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>records}),sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.environment===b.environment},
 '../../offline/upload-queue':{sameQueueIdentity:(a,b)=>b?a.scope===b.scope:current()},'../../../modules/roadguard-offline-crypto':{NATIVE_ACCEPTANCE_VERIFIED:false,offlineQaNativeFor:()=>options.qa?{}:null},
 ...options.modules}});}

test('NORMAL batch with durable ACK stays actionable until closeout is confirmed', async () => {
 const taskId = 'repair-task';
 const body = JSON.stringify({ operations: ['REPAIR_ASSESSMENT', 'REPAIR_EXECUTION_START', 'REPAIR_EXECUTION_FINISH']
  .map(kind => ({ kind, taskId })) });
 const record = { id: 'acknowledged', identity, projectId: 'project', proof: { kind: 'signed-field-batch' }, phase: 'RECONCILED', body };
 let closed = false;
 const attempts = [], invalidations = [];
 const s = panel('queue', [record], () => true, { modules: {
  '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: request => invalidations.push(request.queryKey) }) },
  '../../api/crewNormalOffline': {
   normalOfflineCloseoutConfirmed: async () => closed,
   syncNormalOfflineDossier: async (owner, project, task, selected) => {
    attempts.push([owner, project, task, selected]);
    if (attempts.length === 1) throw Error('field_verification_pending');
    closed = true;
    return { record, submitted: true };
   },
  },
 } });
 s.render(); await s.flush();
 assert.match(texts(s), /Máy chủ đã xác nhận các bước thi công/);
 s.press('Tiếp tục gửi hồ sơ'); await s.flush();
 assert.match(texts(s), /Chưa hoàn tất gửi hồ sơ/);
 assert.doesNotMatch(texts(s), /Máy chủ đã nhận hồ sơ sửa chữa/);
 s.press('Tiếp tục gửi hồ sơ'); await s.flush();
 assert.deepEqual(attempts, Array(2).fill([identity, 'project', taskId, record]));
 assert.equal(invalidations.length, 2);
 assert.equal(invalidations[1].join('/'), 'crew-task/current/api/project/repair-task');
 assert.match(texts(s), /Máy chủ đã nhận hồ sơ sửa chữa/);
 assert.ok(!s.nodes().some(n => n.props.title === 'Tiếp tục gửi hồ sơ'));
 s.unmount();
});

test('G03 reconciliation progress ends after failure and a fresh read cannot resurrect it',async()=>{
 const gate=deferred(),record={id:'pending',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'RECEIVED',body:'{}'};
 let calls=0;
 const props={identity,section:'queue',refreshSignal:0};
 const s=panel('queue',[record],()=>true,{props,modules:{'../../offline/crewSignedSync':{reconcileSignedBatch:()=>{calls++;return gate.promise;}}}});
 // Operational rows are on the queue; refresh is supplied by the parent signal.
 s.render();await s.flush();
 s.press('Đối soát kết quả');s.render();
 assert.match(texts(s),/Đang đối chiếu với máy chủ/);
 assert.match(texts(s),/biên nhận|từng thao tác/);
 s.press('Đối soát kết quả');assert.equal(calls,1);
 gate.reject(Error('network unavailable'));await s.flush();
 assert.doesNotMatch(texts(s),/Đang đối chiếu với máy chủ|Đang đối soát kết quả/);
 props.refreshSignal=1;s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Đang đối chiếu với máy chủ|Đang đối soát kết quả/);
 assert.match(texts(s),/Cần đối soát/);assert.equal(record.phase,'RECEIVED');s.unmount();
});
test('G03 queue distinguishes unresolved receipts and confirmed history with accessible real short identifiers',async()=>{
 const records=['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED'].map((phase,i)=>({id:`12345678-000${i}-4000-8000-000000000000`,identity,projectId:'project',proof:{kind:'signed-field-batch'},phase,body:'{}'}));
 const s=panel('queue',records);s.render();await s.flush();
 const before=texts(s);assert.match(before,/Đang chờ đồng bộ/);assert.equal((before.match(/Chưa xác định kết quả/g)||[]).length,2);assert.match(before,/Cần đối soát/);
 assert.equal((before.match(/^Đã xác nhận$/gm)||[]).length,1); // Only the aggregate label until history is expanded.
 s.nodes().find(n=>n.props.accessibilityLabel==='Lịch sử đã xác nhận').props.onPress();s.render();assert.equal((texts(s).match(/^Đã xác nhận$/gm)||[]).length,2);
 const ids=s.nodes().filter(n=>n.props.accessibilityHint==='Nhấn giữ để xem và sao chép mã đầy đủ');
 assert.equal(ids.length,5);assert.equal(new Set(ids.map(n=>n.props.accessibilityLabel)).size,5);
 assert.ok(ids.every(n=>typeof n.props.onLongPress==='function'));assert.ok(!texts(s).includes(records[0].id));
 assert.deepEqual(records.map(r=>r.phase),['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED']);s.unmount();
});
test('QA acceptance notes are absent from mobile while unavailable-device warnings remain',async()=>{
 const s=panel('device',[],()=>true,{qa:true,capability:{signingUsable:true,agreementUsable:true}});s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Có thể ký thử nghiệm|Chưa nghiệm thu cho thiết bị thật/);
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Chi tiết kỹ thuật'));
 assert.doesNotMatch(texts(s),/Chưa đủ xác thực từ thiết bị để gửi ngoại tuyến/);s.unmount();
 for(const options of [{qa:false,capability:{signingUsable:true,agreementUsable:true}},{qa:true},{qa:true,capability:{signingUsable:true,agreementUsable:false}}]){
  const blocked=panel('device',[],()=>true,options);blocked.render();await blocked.flush();assert.doesNotMatch(texts(blocked),/Có thể ký thử nghiệm/);assert.match(texts(blocked),/Chưa đủ xác thực từ thiết bị để gửi ngoại tuyến/);blocked.unmount();
 }
});
test('mixed evidence rejection explains the server requirement without claiming confirmed submission or asking for fake evidence',async()=>{
 const s=panel('queue',[{id:'mixed',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'RECEIVED',body:'{}',terminalItems:[{originId:'submission',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Hồ sơ này bị từ chối vì thiếu ảnh/);assert.match(texts(s),/Gói đã ký và nháp vẫn được giữ/);
 assert.doesNotMatch(texts(s),/Đã gửi hồ sơ|Đã nộp/);s.unmount();
});
test('device journal keeps distinct registrations and displays real registration times without key material',async()=>{
 const records=[0,1].map(i=>({id:'enrollment-'+i,identity,projectId:'project-'+i,proof:{kind:'enrollment'},phase:'RECONCILED',body:'{}',receipt:{registeredAt:`2026-12-0${i+1}T10:00:00Z`,deviceId:'device-'+i,signingPublicKey:'PRIVATE-TECHNICAL-KEY'}}));
 const s=panel('device',records);s.render();await s.flush();const text=texts(s);
 assert.equal((text.match(/Đăng ký thiết bị/g)||[]).length,2);assert.equal((text.match(/Đăng ký lúc/g)||[]).length,2);
 for(const r of records)assert.ok(text.includes(new Date(r.receipt.registeredAt).toLocaleString('vi-VN')));
 assert.doesNotMatch(text,/PRIVATE-TECHNICAL-KEY/);assert.equal(records.length,2);s.unmount();
});
test('observation rejection asks for reconciliation, never invented photos or retry of rejected packet',async()=>{
 const s=panel('queue',[{id:'old',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'RECEIVED',body:JSON.stringify({operations:[{originId:'old-origin',kind:'FIELD_SUBMISSION',fieldSubmission:{visitObservation:{outcome:'SITE_INACCESSIBLE'}}}]}),terminalItems:[{originId:'old-origin',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Ghi nhận quan sát chưa được máy chủ chấp nhận/);assert.match(texts(s),/đối soát/);assert.doesNotMatch(texts(s),/chụp thêm|thiếu ảnh/);
 assert.ok(!s.nodes().some(n=>/Gửi gói đã ký|gửi lại đúng gói/.test(n.props.title??'')));s.unmount();
});

test('mixed batch resolves missing evidence by rejected origin, not by an unrelated observation',async()=>{
 const s=panel('queue',[{id:'mixed-origin',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'REJECTED',body:JSON.stringify({operations:[
  {originId:'visit',kind:'FIELD_SUBMISSION',fieldSubmission:{visitObservation:{outcome:'SITE_INACCESSIBLE'}}},
  {originId:'ordinary',kind:'FIELD_SUBMISSION',fieldSubmission:{}}
 ]}),terminalItems:[{originId:'ordinary',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Hồ sơ này bị từ chối vì thiếu ảnh/);assert.doesNotMatch(texts(s),/Ghi nhận quan sát chưa/);s.unmount();
});

test('unknown terminal rejection does not promise an unavailable reconciliation button',async()=>{
 const s=panel('queue',[{id:'rejected',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'REJECTED',body:'{}',terminalItems:[{originId:'x',state:'REJECTED',code:'unknown_reason'}]}]);s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Chọn Đối soát kết quả/);assert.match(texts(s),/người phụ trách/);s.unmount();
});
test('overview routes to long sections without embedding diagnostics or histories',async()=>{
 let current=true;const s=panel('overview',[],()=>current);s.render();await s.flush();
 assert.match(texts(s),/Không có hồ sơ đang chờ/);assert.doesNotMatch(texts(s),/Chưa đủ xác thực|ký thử nghiệm/);
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Chi tiết kỹ thuật'));
 for(const label of ['Xem hàng đợi','Bản tải & khôi phục','Thiết bị & nhật ký'])s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();
 assert.deepEqual(s.nav.map(n=>n.params.section),['queue','downloads','device']);
 const action=s.nodes().find(n=>n.props.accessibilityLabel==='Xem hàng đợi').props.onPress;current=false;action();assert.equal(s.nav.length,3);s.unmount();
 const qa=panel('overview',[],()=>true,{qa:true,capability:{signingUsable:true,agreementUsable:true}});qa.render();await qa.flush();
 assert.doesNotMatch(texts(qa),/Chưa đủ xác thực|ký thử nghiệm|Chưa nghiệm thu/);qa.unmount();
});
test('download grouping retains every timestamp and distinct recovery instructions, sharing only identical notice',async()=>{
 const records=[0,1,2].map(i=>({id:'snapshot-'+i,identity:{...identity,scope:'old'},projectId:'project',proof:{kind:'snapshot'},phase:'RECONCILED',body:JSON.stringify({taskId:'task'}),receipt:{taskId:'task',taskCode:'SAU-03',downloadedAt:`2026-11-${20+i}T10:00:00Z`}}));
 records.push({id:'pending',identity:{...identity,scope:'old'},projectId:'project',proof:{kind:'snapshot'},phase:'RECEIVED',body:JSON.stringify({taskId:'task'}),receipt:{taskId:'task'},terminalItems:[{state:'STALE_SNAPSHOT'}]});
 const s=panel('downloads',records);s.render();await s.flush();
 const toggle=s.nodes().find(n=>n.props.accessibilityLabel?.includes('4 bản tải'));assert.ok(toggle);toggle.props.onPress();s.render();
 const text=texts(s);assert.doesNotMatch(text,/Tất cả bản tải được giữ nguyên|Trạng thái xác nhận được hiển thị riêng/);assert.equal((text.match(/xác nhận lại phiên hoặc cập nhật dữ liệu/g)||[]).length,1);
 assert.equal((text.match(/Tải lúc /g)||[]).length,3);assert.match(text,/Dữ liệu nguồn đã thay đổi/);
 assert.equal((text.match(/^Cần xác nhận lại$/gm)||[]).length,3);assert.ok(!s.nodes().some(n=>n.props.title==='Mở dữ liệu nhiệm vụ'));s.unmount();
});
test('device details omit Android API metadata and retain the disabled native gate',async()=>{
 const s=panel('device');s.render();await s.flush();assert.doesNotMatch(texts(s),/Phiên bản Android|API 34/);assert.match(texts(s),/Chưa đủ xác thực từ thiết bị để gửi ngoại tuyến/);
 assert.ok(s.nodes().some(n=>n.props.title==='Đọc lại nhật ký'));s.press('Đọc lại nhật ký');await s.flush();assert.match(texts(s),/Chưa có bản ghi/);s.unmount();
});

test('child route accepts only Crew presentation sections',()=>{
 for(const [value,expected] of [['downloads','downloads'],[['device','queue'],'device'],['arbitrary','queue'],[undefined,'queue']]){
  const s=screen('app/(crew)/sync-details.tsx',{params:{section:value},modules:{'./sync':{default:'CrewSyncScreen',__esModule:true}}});s.render();assert.equal(s.nodes()[0].props.section,expected);s.unmount();
 }
});
test('each retained draft opens its own exact read-only presentation; current workflow route is unchanged',async()=>{
 const rows=[0,1].map(i=>({id:'row'+i,projectId:'project',taskId:'task',taskCode:'FIELD-12345678123412341234123456789abc',measurements:i+1,photos:i,verifiedPhotos:0,currentSession:i===0,hasCommand:false}));
 const s=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../../offline/upload-queue':{sameQueueIdentity:()=>true},
  '../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>rows,readCrewLocalTaskCode:async()=>null,groupCrewLocalDrafts:()=>[{latest:rows[0],versions:2,hasCommand:false}]},
 }});s.render();await s.flush();assert.match(texts(s),/Hồ sơ đo kiểm/);assert.match(texts(s),/Mã nhiệm vụ: FIELD-12345678/);
 assert.equal(s.nodes().find(n=>n.props.value===rows[0].taskCode).props.value,rows[0].taskCode);
 s.nodes().find(n=>n.props.accessibilityLabel==='Xem 2 bản lưu').props.onPress();s.render();
 for(let i=0;i<2;i++){s.press(`Xem bản lưu ${i+1}`);s.render();const preview=s.nodes().find(n=>n.type==='CrewDraftPreview');assert.equal(preview.props.row.id,rows[i].id);preview.props.onClose();s.render();}
 s.press('Mở hồ sơ');assert.equal(s.nav[0].pathname,'/(crew)/field-review');assert.equal(s.nav[0].params.id,'task');s.unmount();
});
function reader(db,current=()=>true){
 const file='src/components/crew/CrewDraftPreview.tsx',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='readCrewDraftPresentation');
 const code=ts.transpileModule(fn.getText().replace(/^export /,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return vm.runInNewContext(code+';readCrewDraftPresentation',{openDatabase:()=>db,sameQueueIdentity:current,decodeFieldDraft:JSON.parse});
}
const key='t05b:'+JSON.stringify(['api','crew','project','task']);
const row={id:key+':'+JSON.stringify('current')+':generation-1',projectId:'project',taskId:'task'};
const draft={actor:'crew',scope:'current',environment:'api',projectId:'project',taskId:'task',measurements:[{type:'Area',value:2,unit:'m²',notes:'private'}],captures:[{purpose:'BEFORE',verified:true,uri:'private-uri',checksum:'private-checksum',capturedAt:null}],command:{body:'private-command'}};
test('exact draft presentation queries by ID and kind, returns no URI, command, scope or transport metadata',async()=>{
 const calls=[],read=reader({getFirstAsync:async(...args)=>{calls.push(args);return {payload:JSON.stringify(draft)};}});
 const result=await read(identity,row);assert.equal(calls.length,1);assert.deepEqual(calls[0].slice(1),[row.id,'T05B_FIELD']);
 assert.equal(result.measurements[0].value,2);assert.doesNotMatch(JSON.stringify(result),/private|scope|command|checksum/);
});
test('exact draft read fails closed on session change during await',async()=>{
 let current=true;const pending=deferred(),read=reader({getFirstAsync:()=>pending.promise},()=>current);
 const result=read(identity,row);current=false;pending.resolve({payload:JSON.stringify(draft)});await assert.rejects(result,/crew_session_changed/);
});
test('draft preview refuses wrong identity, resource, scope provenance, missing row and foreign row ID',async()=>{
 for(const patch of [{actor:'other'},{environment:'other'},{projectId:'other'},{taskId:'other'},{scope:'["other","old"]'}]){
  const read=reader({getFirstAsync:async()=>({payload:JSON.stringify({...draft,...patch})})});await assert.rejects(read(identity,row));
 }
 await assert.rejects(reader({getFirstAsync:async()=>null})(identity,row));
 await assert.rejects(reader({getFirstAsync:async()=>{throw Error('should not read');}})(identity,{...row,id:'foreign'}),/field_draft_invalid/);
 await assert.rejects(reader({})(identity.role==='REPAIR_CREW'?{...identity,role:'REPORTER'}:identity,row),/crew_session_changed/);
});
test('retained old-session generation remains readable without becoming current authority',async()=>{
 const old=JSON.stringify(['crew','old']),oldRow={...row,id:key+':'+JSON.stringify(old)+':generation-2'};
 const result=await reader({getFirstAsync:async()=>({payload:JSON.stringify({...draft,scope:old})})})(identity,oldRow);
 assert.equal(result.photos.length,1);assert.equal(result.scope,undefined);
});
