const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QueryClient,InfiniteQueryObserver}=require('@tanstack/react-query');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');

// Executes shipped screens and API helpers with deterministic query/native boundaries.
// These are logic tests, not Android rendering or HTTP verification.
const id='89e9b452-1111-4111-8111-123456789abc';
const otherId='7ba917d4-1111-4111-8111-123456789abc';
const report=(patch={})=>({id,description:'Nứt tấm bê tông gần cầu',createdAt:'2026-11-12T03:00:00Z',
 version:'v1',reportCode:'AB234',routingStatus:'ASSIGNED',evidence:[{id:'e1'}],supplements:[],publicUpdates:[],...patch});
const progress=(patch={})=>({reportId:id,supplementRequest:null,items:[],completed:0,total:0,complete:false,...patch});
const trackData=(...items)=>({pages:[{items,nextCursor:null}]});
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join(' ');
const cards=s=>s.nodes().filter(n=>n.type==='AnimatedPressable'&&n.props.accessibilityLabel?.startsWith('Xem chi tiết phản ánh'));
function fixture(file='track',patch={},progressPatch={}){
 let s,configs=[],refreshes=0,more=0;
 const result={data:file==='track'?{pages:[{items:[report()],nextCursor:null}]}:{report:report()},
  isPending:false,isError:false,isFetching:false,isFetchingNextPage:false,hasNextPage:false,
  refetch:async()=>{refreshes++;},fetchNextPage:async()=>{more++;},...patch};
 const actual=()=>s.h.load('src/api/reporterApi.ts');
 const hook=config=>{
  configs.push(config);
  return config.queryKey[0]==='reporter-progress-m13' ? {isError:false,...progressPatch} : result;
 };
 s=screen(`app/(reporter)/${file}.tsx`,{params:{reportId:id},api:{
  reporterReportsOptions:(...args)=>actual().reporterReportsOptions(...args),
  reportItemsFromPages:(...args)=>actual().reportItemsFromPages(...args),
  canShowReportPages:(...args)=>actual().canShowReportPages(...args),
  ...progressPatch.api,
 },modules:{'@tanstack/react-query':{useInfiniteQuery:hook,useQuery:hook},
 '../../src/components/EmptyState':{EmptyState:'EmptyState'},
 '../../src/components/Card':{Card:'Card'},
 '../../src/api/authApi':{passwordSessionIdentity:token=>s.h.load('src/api/authApi.ts').passwordSessionIdentity(token)}}});
 s.h.login();s.render();
 return {s,result,configs,actual,refreshes:()=>refreshes,more:()=>more};
}

test('own-report cards show the server code, bounded description, date, evidence count and public status',()=>{
 const {s}=fixture('track',{data:trackData(report({publicStatus:'PROCESSING'}))});
 assert.match(text(s),/Nứt tấm bê tông gần cầu/);
 assert.match(text(s),/12\/11\/2026/);assert.match(text(s),/1 ảnh hiện trường/);
 assert.match(text(s),/Đang xử lý/);
 const description=s.nodes().find(n=>n.type==='Text'&&n.props.children.includes('Nứt tấm bê tông gần cầu'));
 assert.equal(description.props.numberOfLines,2);
 assert.match(text(s),/AB234/);
 assert.ok(!text(s).includes(id));
 assert.doesNotMatch(text(s),/%|hoàn thành|tiến độ/i);
 assert.equal(s.nodes().filter(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Nhập đúng mã phản ánh hoặc UUID').length,1);s.unmount();
});
test('Reporter Track and Detail expose only valid PM13 codes to long-press',()=>{
 for(const reportCode of ['AB234',id,'IO1AB',undefined]){
  const entry=report({reportCode});
  const {s}=fixture('track',{data:trackData(entry)});
  const detail=fixture('report-detail',{data:{report:entry}}).s;
  for(const view of [s,detail]){
   const label=reportCode==='AB234'?reportCode:'Phản ánh hiện trường';
   const code=view.nodes().find(n=>n.type==='Text'&&n.props.children.includes(label));
   assert.ok(code,label);
   assert.equal(typeof code.props.onLongPress,reportCode==='AB234'?'function':'undefined');
   assert.ok(!text(view).includes(id));
   if(reportCode==='IO1AB')assert.ok(!text(view).includes(reportCode));
  }
  cards(s)[0].props.onPress();
  assert.equal(s.nav.at(-1).params.reportId,id);
  s.unmount();detail.unmount();
 }
});
for(const routingStatus of ['ASSIGNED','UNASSIGNED','FUTURE',undefined]){
 test(`card status stays unknown in the absence of a public status with routing ${routingStatus}`,()=>{
  const {s}=fixture('track',{data:trackData(report({routingStatus,reportCode:undefined}))});
  assert.match(text(s),/Chưa xác định/);assert.match(text(s),/Phản ánh hiện trường/);
  assert.ok(!text(s).includes(id));assert.doesNotMatch(text(s),/FUTURE|phân tuyến|hoàn thành|đang sửa|#HH/i);s.unmount();
 });
}
test('card opens real UUID and refresh/pagination remain explicit actions',async()=>{
 const f=fixture('track',{hasNextPage:true});const {s}=f;
 assert.equal(f.more(),0);cards(s)[0].props.onPress();
 assert.equal(s.nav[0].pathname,'/(reporter)/report-detail');assert.equal(s.nav[0].params.reportId,id);
 const refresh=()=>s.nodes().find(n=>n.props.testID==='refresh-reports');
 assert.equal(refresh().props.testID,'refresh-reports');assert.equal(refresh().props.accessibilityLabel,'Làm mới phản ánh');
 assert.doesNotMatch(text(s),/Các phản ánh bạn đã gửi/);
 const before=f.refreshes();refresh().props.onPress();assert.equal(f.refreshes(),before+1);
 await s.press('Tải thêm phản ánh');assert.equal(f.more(),1);
 f.result.isFetching=true;s.render();assert.equal(s.nodes().find(n=>n.props.title==='Tải thêm phản ánh').props.disabled,true);
 const busy=refresh();
 assert.equal(busy.props.disabled,true);assert.equal(busy.props.accessibilityState.busy,true);
 s.unmount();
});
test('all loaded pages render once per real ID without implicit loading',()=>{
 const f=fixture('track',{hasNextPage:true,data:{pages:[{items:[report()],nextCursor:'next'},
  {items:[report(),report({id:'second',description:'Vỡ mép tấm'})],nextCursor:'last'}]}});
 assert.equal(cards(f.s).length,2);assert.match(text(f.s),/Vỡ mép tấm/);assert.equal(f.more(),0);f.s.unmount();
});
test('Track starts previews only for viewable rows, including rows beyond the first six',()=>{
 const items=Array.from({length:8},(_,i)=>report({id:`report-${i}`}));
 const {s}=fixture('track',{data:{pages:[{items,nextCursor:null}]}});
 const thumbnails=()=>s.nodes().filter(n=>n.type==='ReporterReportThumbnail'&&n.props.visible);
 const list=s.nodes().find(n=>n.type==='FlatList');
 assert.equal(thumbnails().length,0);
 list.props.onViewableItemsChanged({viewableItems:[{item:items[7]}]});
 s.render();
 assert.deepEqual(thumbnails().map(n=>n.props.report.id),[items[7].id]);
 s.unmount();
});
test('thumbnail shows the locally identified primary independently and keeps its preview on reentry',async()=>{
 const source={...report(),evidence:[
  {id:'secondary',fileId:'file-secondary',fileVersion:'v1',captureRole:'SECONDARY'},
  {id:'primary',fileId:'file-primary',fileVersion:'v2',captureRole:'PRIMARY',localPreview:{uri:'file:///local/primary.jpg'}},
 ]};
 const pending=deferred(), calls=[];
 let releases=0;
 const props={report:source,scope:'fixture-scope',visible:true,fallback:'placeholder'};
 const s=screen('src/components/reporter/ReporterReportThumbnail.tsx',{
  expose:'VersionedThumbnail',exportName:'VersionedThumbnail',props,modules:{
   '../../api/client':{apiClient:{defaults:{baseURL:'https://fixture.invalid/api/v1'}}},
   '../../api/reporterApi':{downloadReportEvidenceReal:()=>assert.fail('Expected the versioned preview path')},
   '../../api/reporterEvidencePreview':{openPrivateReportPreview:(...args)=>{
    calls.push(args);
    return pending.promise;
   }},
   '../../store/reporterEvidence':{resolveReporterEvidence:async value=>value.evidence},
  },
 });
 s.render();await s.flush();
 assert.equal(s.nodes().some(n=>n.type==='Image'),false);
 assert.equal(calls.length,1);
 assert.equal(calls[0][1],'primary');
 assert.equal(calls[0][2].fileVersion,'v2');
 assert.equal(calls[0][2].localPreview.uri,'file:///local/primary.jpg');
 pending.resolve({uri:'file:///verified/primary.jpg', release:()=>{releases++;}});
 await s.flush();
 const image=()=>s.nodes().find(n=>n.type==='Image');
 assert.equal(image().props.source.uri,'file:///verified/primary.jpg');
 props.visible=false;s.render();
 props.visible=true;props.report={...source};s.render();await s.flush();
 assert.equal(image().props.source.uri,'file:///verified/primary.jpg');
 assert.equal(calls.length,1);
 s.unmount();
 assert.equal(releases,1);
});
test('empty success offers new report; errors and pending do not claim empty success',()=>{
 const empty=fixture('track',{data:{pages:[{items:[],nextCursor:null}]}});
 const state=empty.s.nodes().find(n=>n.type==='EmptyState');assert.ok(state);state.props.onAction();
 assert.equal(empty.s.nav[0],'/(reporter)/report');empty.s.unmount();
 for(const patch of [{isError:true,data:undefined},{isPending:true,data:undefined}]){
  const {s}=fixture('track',patch);assert.ok(!s.nodes().some(n=>n.type==='EmptyState'));
  if(patch.isError)assert.match(text(s),/Không tải được danh sách/);s.unmount();
 }
});
for(const status of [401,403,404])test(`list/detail hide stale content on ${status}`,()=>{
 for(const file of ['track','report-detail']){
  const {s}=fixture(file,{isError:true,error:{response:{status}},isFetchNextPageError:true});
  assert.doesNotMatch(text(s),/Nứt tấm|Đã phân tuyến/);assert.equal(cards(s).length,0);
  assert.ok(!s.nodes().some(n=>n.props.title==='Bổ sung theo yêu cầu'));s.unmount();
 }
});
test('transient next-page failure retains authorized loaded cards and retry',async()=>{
 const f=fixture('track',{isError:true,isFetchNextPageError:true,error:{response:{status:503}},hasNextPage:true});
 assert.equal(cards(f.s).length,1);assert.match(text(f.s),/Không tải thêm được/);
 await f.s.press('Tải thêm phản ánh');assert.equal(f.more(),1);f.s.unmount();
});
test('logout disables reads, refresh and private content on both screens',async()=>{
 for(const file of ['track','report-detail']){
  const f=fixture(file);f.s.h.logout();f.s.render();
  assert.equal(f.configs.at(-1).enabled,false);assert.doesNotMatch(text(f.s),/Nứt tấm|Đã phân tuyến/);
  const before=f.refreshes();const scroll=f.s.nodes().find(n=>n.type===(file==='track'?'FlatList':'ScrollView'));
  scroll.props.refreshControl.props.onRefresh();assert.equal(f.refreshes(),before);f.s.unmount();
 }
});
test('screen query keys partition both list and detail on account/session change',()=>{
 for(const file of ['track','report-detail']){
  const f=fixture(file);const first=JSON.stringify(f.configs.at(-1).queryKey);
  f.result.data=undefined;f.s.h.login('REPORTER','actor-b');f.s.render();
  assert.notEqual(JSON.stringify(f.configs.at(-1).queryKey),first);assert.doesNotMatch(text(f.s),/Nứt tấm/);f.s.unmount();
 }
});
test('a previously rendered Track card cannot navigate after an account switch',()=>{
 const {s}=fixture();
 const open=cards(s)[0].props.onPress;
 s.h.login('REPORTER','actor-b');
 open();
 assert.deepEqual(s.nav,[]);
 s.unmount();
});
test('Detail rejects a wrong-Report M12 read before resolving evidence',async()=>{
 const mismatch=report({id:otherId});
 Object.defineProperty(mismatch,'evidence',{get:()=>assert.fail('Wrong-Report evidence was read')});
 const f=fixture('report-detail',{}, {api:{getOwnReportReal:async()=>({report:mismatch,etag:'"v1"'})}});
 const read=f.configs.find(config=>config.queryKey[0]==='reporter-detail').queryFn;
 await assert.rejects(read({signal:new AbortController().signal}),{message:'report_scope_mismatch'});
 f.s.unmount();
});
test('Detail scopes public status, AFTER evidence and Supplement to the requested Report',()=>{
 const r=report({routingStatus:'UNASSIGNED'});
 const f=fixture('report-detail',{data:{report:r,etag:'"v1"'}},{data:progress({reportId:otherId,
  publicStatus:'REPAIRED',afterPhotoIds:['wrong-photo'],supplementRequest:{requestId:'foreign-request'}})});
 assert.match(text(f.s),/Chưa xác định/);
 assert.doesNotMatch(text(f.s),/Đã sửa xong|Ảnh hoàn công/);
 assert.ok(f.s.nodes().some(n=>n.props.title==='Bổ sung thông tin'));
 assert.ok(!f.s.nodes().some(n=>n.props.title==='Bổ sung theo yêu cầu'));
 f.s.unmount();
});
test('Detail ignores unrelated legacy progress and requires a strong report version',()=>{
 const m13=progress({supplementRequest:{requestId:'own-request',reasonCode:'UNCLEAR_PHOTO'}});
 for(const [routingStatus,etag,allowed] of [['UNASSIGNED','"v1"',true],['ASSIGNED','"v1"',true],['UNASSIGNED','',false],['ASSIGNED','W/"v1"',false],[null,'"v1"',false]]){
  const {s}=fixture('report-detail',{data:{report:report({routingStatus}),etag}},{data:m13});
  assert.ok(!s.nodes().some(n=>n.props.testID==='w09-supplement-banner'));
  assert.equal(s.nodes().some(n=>n.props.title==='Bổ sung thông tin'),allowed);
  assert.ok(!s.nodes().some(n=>n.props.title==='Bổ sung theo yêu cầu'));
  s.unmount();
 }
});
test('real API215 pagination and late results stay in their original query partition',async()=>{
 const f=fixture(),calls=[],pending=deferred();const api=f.actual();
 f.s.h.client.get=async(path,options)=>{calls.push([path,options.params]);
  if(options.params.cursor)return pending.promise;
  return {data:{items:[report()],nextCursor:'opaque-next'}};
 };
 const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
 const observer=new InfiniteQueryObserver(client,api.reporterReportsOptions('actor-a/session-a'));
 const unsubscribe=observer.subscribe(()=>{});
 try{
  await observer.refetch();const next=observer.fetchNextPage();
  observer.setOptions({...api.reporterReportsOptions('actor-b/session-b'),enabled:false});
  pending.resolve({data:{items:[report({id:'old-session-page'})],nextCursor:null}});await next;
  assert.equal(observer.getCurrentResult().data,undefined);
  assert.ok(calls.every(([path])=>path==='/reports'));assert.equal(calls[1][1].cursor,'opaque-next');
 }finally{unsubscribe();client.clear();f.s.unmount();}
});
test('detail presents only published BE updates and retains supplement/evidence context',async()=>{
 const update={id:'publication-id',summary:'Ban quản lý đã công bố thông tin khảo sát',publishedAt:'2026-11-12T04:00:00Z',evidenceIds:['public-evidence']};
 const f=fixture('report-detail',{data:{etag:'"v1"',report:report({routingStatus:'UNASSIGNED',repairProgress:null,publicUpdates:[update],supplements:[{id:'s',description:'Bổ sung vị trí',createdAt:'2026-11-12T04:00:00Z'}]})}});
 assert.match(text(f.s),/Cập nhật từ Ban quản lý dự án/);assert.match(text(f.s),/Công bố lúc/);
 const descriptions=f.s.nodes().filter(n=>typeof n.type==='function'&&n.type.name==='ExpandableDescription');
 assert.deepEqual(descriptions.map(n=>n.props.value),['Nứt tấm bê tông gần cầu','Bổ sung vị trí',update.summary]);
 const preview=f.s.nodes().find(n=>n.props.publication);
 assert.equal(preview.props.publication.id,update.id);assert.equal(preview.props.reportId,id);assert.equal(preview.props.evidenceId,'public-evidence');
 assert.equal(f.configs.some(config=>config.queryKey[0]==='reporter-progress-m13'),false);
 assert.equal(f.s.nodes().some(node=>node.props.title==='Bổ sung theo yêu cầu'),false);
 const before=f.refreshes();f.s.nodes().find(n=>n.type==='ReporterHeader').props.rightAction.props.onPress();assert.equal(f.refreshes(),before+1);f.s.unmount();
 const empty=fixture('report-detail');assert.doesNotMatch(text(empty.s),/Cập nhật từ Ban quản lý dự án|Công bố lúc/);empty.s.unmount();
});

for(const [publicStatus,label,repairStatus,oldLabel] of [
 ['PROCESSING','Đang xử lý','NOT_STARTED','Chưa sửa'],
 ['ACCEPTED','Đã tiếp nhận','IN_PROGRESS','Đang sửa'],
 ['REPAIRED','Đã sửa xong','ACCEPTED','Đã nghiệm thu'],
 ['REJECTED','Bị từ chối','ACCEPTED','Đã nghiệm thu'],
]) test(`Track uses ${publicStatus} instead of the separate ${repairStatus} milestone`,()=>{
 const {s}=fixture('track',{data:trackData(report({publicStatus,repairProgress:{status:repairStatus,publishedAt:'2026-11-13T09:30:00Z'}}))});
 assert.match(text(s),new RegExp(label));assert.doesNotMatch(text(s),new RegExp(oldLabel));s.unmount();
});
test('Track clears the withdrawn public status even when publication history says accepted',()=>{
 const r=report({publicStatus:'REPAIRED',repairProgress:{status:'ACCEPTED',publishedAt:'2026-11-13T09:30:00Z'},
  publicUpdates:[{id:'old',summary:'Đã nghiệm thu',publishedAt:'2026-11-13T09:30:00Z',evidenceIds:[]}]});
 const f=fixture('track',{data:trackData(r)});
 assert.match(text(f.s),/Đã sửa xong/);
 r.publicStatus=undefined;r.repairProgress=null;f.s.render();
 assert.match(text(f.s),/Chưa xác định/);assert.doesNotMatch(text(f.s),/Đã sửa xong|Đã nghiệm thu/);f.s.unmount();
});
for(const [publicStatus,repairProgress] of [[null,null],[undefined,undefined],
 ['FUTURE',{status:'FUTURE',publishedAt:'2026-11-13T09:30:00Z'}],['ACCEPTED?',{status:'ACCEPTED',publishedAt:'invalid'}]]){
 test(`Track keeps unknown status for ${String(publicStatus)} even with separate repair progress`,()=>{
  const {s}=fixture('track',{data:trackData(report({publicStatus,repairProgress}))});
  assert.match(text(s),/Chưa xác định/);assert.doesNotMatch(text(s),/FUTURE|ACCEPTED|Đã nghiệm thu/);s.unmount();
 });
}
{
 const file='report-detail';
 for(const [status,label] of [['NOT_STARTED','Chưa sửa'],['IN_PROGRESS','Đang sửa'],['ACCEPTED','Đã nghiệm thu']]){
  test(`${file} displays only the current published repair milestone: ${status}`,()=>{
   const r=report({repairProgress:{status,publishedAt:'2026-11-13T09:30:00Z'}});
   const {s}=fixture(file,{data:{report:r}});
   assert.match(text(s),new RegExp(label));
   assert.match(text(s),/Công bố lúc .*13\/11\/2026/);
   s.unmount();
  });
 }
 test(`${file} clears withdrawn progress even when publication history says accepted`,()=>{
  const r=report({repairProgress:{status:'ACCEPTED',publishedAt:'2026-11-13T09:30:00Z'},publicUpdates:[{id:'old',summary:'Đã nghiệm thu',publishedAt:'2026-11-13T09:30:00Z',evidenceIds:[]}]});
  const f=fixture(file,{data:{report:r}});
  assert.ok(f.s.nodes().some(n=>n.props.testID==='repair-progress'));
  r.repairProgress=null;f.s.render();
  assert.ok(!f.s.nodes().some(n=>n.props.testID==='repair-progress'));f.s.unmount();
 });
 for(const repairProgress of [null,undefined,{status:'FUTURE',publishedAt:'2026-11-13T09:30:00Z'},{status:'ACCEPTED',publishedAt:'invalid'}]){
  test(`${file} has no invented milestone for ${JSON.stringify(repairProgress)}`,()=>{
   const r=report({repairProgress});
   const {s}=fixture(file,{data:{report:r}});
   assert.ok(!s.nodes().some(n=>n.props.testID==='repair-progress'));s.unmount();
  });
 }
}

test('Track keeps published repairs separate from report status and ignores invalid dates',()=>{
 const {s,result}=fixture('track',{data:trackData(report({repairProgress:{status:'ACCEPTED',publishedAt:'2026-11-12T03:00:00Z'}}))});
 assert.match(text(s),/Đã nghiệm thu/);assert.match(text(s),/Chưa xác định/);
 result.data=trackData(report({repairProgress:{status:'ACCEPTED',publishedAt:'bad'}}));s.render();
 assert.doesNotMatch(text(s),/Đã nghiệm thu/);s.unmount();
});
