const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');

function info(props) {
 return screen('src/components/crew/CrewPhotoInfo.tsx',{exportName:'CrewPhotoInfo',props:{label:'Ảnh',localMetadata:true,...props},
  moduleFactories:{'react-native':({modules})=>({...modules['react-native'],useWindowDimensions:()=>({width:390,height:844,fontScale:1})})},
  modules:{'../Button':{Button:'Button'}}});
}
function text(s){return s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join(' ');}

for(const role of ['PRIMARY','SECONDARY',undefined])test('Reporter missing GPS has one honest status; role='+role,async()=>{
 const s=info({reporterPhoto:{captureRole:role},coordinates:null,capturedAt:'2026-11-30T01:00:00Z'});s.render();
 const modal=()=>s.nodes().find(n=>n.type==='Modal');assert.equal(modal().props.visible,false);
 s.nodes().find(n=>n.props.accessibilityLabel==='Thông tin ảnh: Ảnh').props.onPress();await s.flush();assert.equal(modal().props.visible,true);
 assert.doesNotMatch(text(s),/Vĩ độ|Kinh độ|Sai số|Nguồn GPS/);assert.match(text(s),/Thời gian chụp/);
 assert.match(text(s),role==='SECONDARY'?/GPS chỉ được ghi nhận ở ảnh chính\./:role==='PRIMARY'?/Chưa lấy được vị trí lúc chụp ảnh\./:/Ảnh này chưa có thông tin GPS\./);
 modal().props.onRequestClose();await s.flush();assert.equal(modal().props.visible,false);s.unmount();
});
for(const role of ['PRIMARY','SECONDARY',undefined])test('Reporter stored GPS is preserved even on historical secondary; role='+role,()=>{
 const s=info({reporterPhoto:{captureRole:role},coordinates:{latitude:0,longitude:106.25,accuracyMeters:5,source:'CAPTURE'}});s.render();
 assert.match(text(s),/0.000000/);assert.match(text(s),/106.250000/);assert.match(text(s),/Khoảng 5 m/);assert.match(text(s),/Thiết bị ghi khi chụp/);
 assert.doesNotMatch(text(s),/GPS chỉ được ghi nhận/);s.unmount();
});
test('Crew default presentation is unchanged',()=>{
 const s=info({coordinates:null});s.render();assert.match(text(s),/Vĩ độ/);assert.match(text(s),/Kinh độ/);assert.match(text(s),/Nguồn GPS/);s.unmount();
});
test('draft info uses its own role, coordinates and time for new and supplement forms',()=>{
 const photo={captureRole:'SECONDARY',photoLocation:null,locationSource:'UNKNOWN',capturedAt:'2026-11-30T01:00:00Z'};
 const s=screen('src/components/reporter/PhotoDetails.tsx',{exportName:'PhotoDetails',props:{photo,index:0}});s.render();
 const node=s.nodes().find(n=>n.type==='CrewPhotoInfo');assert.equal(node.props.label,'Ảnh phụ');assert.equal(node.props.coordinates,null);
 assert.equal(node.props.reporterPhoto.captureRole,'SECONDARY');assert.equal(node.props.capturedAt,photo.capturedAt);s.unmount();
});
test('gallery binds preview and metadata to the same item, preserving two columns',()=>{
 const items=[{id:'a',captureRole:'PRIMARY',location:{latitude:10,longitude:106}},{id:'b',captureRole:'SECONDARY',location:null}];
 const s=screen('app/(reporter)/report-detail.tsx',{expose:'EvidenceGallery',exportName:'EvidenceGallery',props:{items,scope:'owner',reportId:'report'},modules:{'../../src/components/Card':{Card:'Card'},'@tanstack/react-query':{useQuery:()=>({})}}});s.render();
 const cells=s.nodes().filter(n=>n.props.testID==='evidence-cell');assert.equal(cells.length,2);
 cells.forEach((cell,i)=>{assert.equal(cell.props.style.width,'48%');const children=cell.props.children.flat(Infinity);
  assert.equal(children.find(n=>n.type?.name==='EvidencePreview').props.evidenceId,items[i].id);
  assert.equal(children.find(n=>n.type?.name==='EvidenceMetadata').props.item,items[i]);});s.unmount();
});
test('detail groups evidence by supplement identity without losing orphan records',()=>{
 const report={id:'r',evidence:[{id:'original'},{id:'s-photo',supplementId:'s1'},{id:'orphan',supplementId:'missing'}],supplements:[{id:'s1',description:'Extra'}],publicUpdates:[]};
 const s=screen('app/(reporter)/report-detail.tsx',{params:{reportId:report.id},modules:{'../../src/components/Card':{Card:'Card'},'../../src/api/authApi':{passwordSessionIdentity:()=> 'owner'},'@tanstack/react-query':{useQuery:()=>({data:{report,etag:'"v1"'},refetch(){}})}}});s.h.login();s.render();
 const galleries=s.nodes().filter(n=>n.type?.name==='EvidenceGallery');assert.equal(galleries.length,2);
 assert.deepEqual(galleries.map(n=>Array.from(n.props.items,e=>e.id)),[['original','orphan'],['s-photo']]);
 assert.doesNotMatch(text(s),/Vị trí & thông tin ảnh/);s.unmount();
});
