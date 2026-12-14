"use strict";

// All timestamps, observations and GPS samples are local review fixtures.
const demoEpoch=Date.now();
const assignedHours={"044":0.5,"046":30,"041":3,"038":56,"045":26,"032":210,"058":7};
const assignedAt=t=>assignedHours[keyOf(t)]==null?null:demoEpoch-assignedHours[keyOf(t)]*3600000;
function taskChoices(rows,action) {
  return rows.sort((a,b)=>(a.due??Infinity)-(b.due??Infinity)||assignedAt(b)-assignedAt(a)).map((t,i)=>{
    const at=assignedAt(t), id=keyOf(t), late=t.due!=null&&t.due<Date.now();
    const age=at==null?"Chưa rõ giờ giao":vietnamDay(at)===today?"Mới giao hôm nay":"Giao trước hôm nay";
    const badge=late?"Quá hạn":!t.due?"Chưa có hạn":vietnamDay(t.due)===today?"Hạn hôm nay":"Sắp tới";
    const next=drafts.get(id+"-main")?.fast?"Chụp sau sửa":t.mode==="normal"?"Chọn lỗi trong gói":t.mode==="survey"?"Ghi lỗi mới":"Chụp ảnh đo";
    return button(`<span class="row-meta"><b class="task-code mono">${t.code}</b>
        <span class="badge" data-tone="${late?"danger":t.due?"warning":"neutral"}">${badge}</span></span>
      <strong>${t.title}</strong><span class="choice-place">${t.location}</span>
      <span class="choice-meta">${age}${at?" · "+timedDate(at):""}</span>
      <span class="row-meta"><b>${t.due?"Hạn "+timedDate(t.due):"Chưa có hạn nộp"}</b>${icon("right")}</span>
      <small>${action==="detail"?(id==="046"?"Giao lại · Chỉ nhận":"Chờ nhận"):(t.status==="supplement"?"Cần sửa lại":statuses[t.status].title)+" · "+next}</small>`,
      action,id,"task-choice"+(i===0&&t.due?" first-choice":""));
  }).join("");
}
function receiving() {
  const list=pending();
  openSheet("Nhận việc",hint(online?"Hạn gần nhất xếp trước. Chọn việc để xem và nhận.":"Đang ngoại tuyến. Kết nối để nhận nhiệm vụ.")+
    (taskChoices(list,"detail")||hint("Bạn đã xử lý hết phân công."))+
    button(online?"Thử mất mạng":"Bật mạng mô phỏng","toggle-network","receiving","plain"));
}
function photoMenu() {
  const rows=buildDemoTasks(today).filter(t=>["working","accepted","supplement"].includes(t.status));
  openSheet("Chọn việc để chụp",hint("Quá hạn trước, sau đó đến hạn gần nhất. Ảnh được lưu theo từng lỗi.")+
    (taskChoices(rows,"photo-job")||hint("Chưa có việc có thể chụp.")));
}

const gpsPresets=[
  [18,8,"Trong vùng"],[60,12,"Đúng 60 m"],[80,15,"Cần đối chiếu"],[120,20,"Đúng 120 m"],
  [132,9,"Ngoài vùng"],[18,75,"GPS yếu"],[null,null,"Mất GPS"],[10,8,"Qua đầu tuyến"]
];
function sampleGps(d,phase) {
  if(phase==="after" && d.fast) return {tone:"success",title:"Dùng GPS trước sửa",note:"Fast Track · Ảnh sau chỉ ghi giờ và lần sửa.",skip:true};
  const anchor=d.media.before[0]?.gps;
  if(phase==="before" && anchor) return {...anchor,locked:true,title:"Đã chốt GPS ảnh 1",note:"Các góc chụp sau dùng chung mốc này."};
  const [distance,accuracy]=gpsPresets[d.preset];
  const point={distance,accuracy,base:d.index==="new"?"tim tuyến":"lỗi gốc"};
  const draft=note=>({...point,tone:"danger",blocked:true,title:"Chỉ lưu nháp",note});
  if(accuracy===null||accuracy>60) return draft("Chờ GPS có sai số tối đa 60 m rồi chụp lại.");
  if(d.index==="new" && (distance>60||d.preset===7)) return draft("Ngoài tuyến bảo hành. Kiểm tra tim tuyến và hai đầu tuyến.");
  if(phase==="before" && distance>60) return {...point,tone:"warning",title:"Kiểm tra đúng lỗi",note:"Đối chiếu ảnh và vị trí gốc trước khi chụp."};
  if(phase==="after") {
    if(distance>120) return draft("Còn "+(distance-120)+" m tới ngưỡng nộp 120 m.");
    if(distance>60) return {...point,tone:"warning",title:"Nộp kèm cảnh báo",note:"Trên 60 đến 120 m · PM cần đối chiếu ảnh."};
  }
  return {...point,tone:"success",title:phase==="after"?"Trong vùng nộp":"Sẵn sàng lấy GPS",
    note:phase==="after"?"Trong 60 m · Kiểm tra riêng từng ảnh sau.":"Ảnh đầu tiên sẽ chốt vị trí cho cả bộ."};
}
function gpsText(g) {
  if(g.skip) return "Dùng mốc trước sửa";
  return g.accuracy==null?"Chưa có tín hiệu GPS":`${g.distance} m tới ${g.base} · Sai số ${g.accuracy} m`;
}
function gpsPanel(d,phase) {
  const g=sampleGps(d,phase), editable=!g.locked&&!g.skip;
  return `<section class="gps-box" data-tone="${g.tone}" aria-live="polite">
    <div class="section-top"><b>${icon(g.tone==="success"?"check":"alert")}${g.title}</b>
    ${editable?button("Thử GPS","gps-test","","gps-test"):""}</div>
    ${g.skip?"":`<strong>${gpsText(g)}</strong>`}<small>${g.note}</small>
  </section>`;
}
function camera(d,phase) {
  const map=d.index!=="new" && !d.fast;
  return gpsPanel(d,phase)+(map?locatorView(d,phase):"")+
    '<div id="capture-body">'+captureBody(d,phase)+'</div>';
}
function refreshCapture(d,phase) {
  if (phase==="before") {
    document.querySelector(".gps-box").outerHTML=gpsPanel(d,phase);
    const key=document.querySelector(".locator-key span");
    if (key) key.textContent=d.before?"Ảnh 1":"Bạn";
  }
  byId("capture-body").innerHTML=captureBody(d,phase);
}
function captureBody(d,phase) {
  const n=d[phase], after=phase==="after";
  const label=after?"Sau sửa":d.repair?"Trước sửa":d.index==="new"?"Lỗi mới":"Đo đạc";
  const ref=after?button(`<img src="${photoSrc(d,"before")}" alt="">Ảnh trước`,"inspect-photo","before-0","ref-shot"):"";
  return `<div class="camera angle-${n%3}"><img src="${photoSrc(d,phase)}" alt="Mặt đường minh họa"><span>${label} · ${types[d.type]}</span><i></i>${ref}</div>
    <div class="section-top"><b>${n} ảnh đạt · tối thiểu 3</b>${button("Bỏ ảnh cuối","undo-photo","","plain",n?"":"disabled")}</div>
    <div class="shutter-row">${button("Quay lại","back","","plain")}${button(icon("camera"),"capture","","shutter",'aria-label="Chụp ảnh mẫu"')}${button("Dùng ảnh","use-photos","","plain",n>=3?"":"disabled")}</div>
    ${draftNotice(d,phase)}${thumbs(d,phase)}${hint("Ảnh và GPS mô phỏng. Kiểm tra độ rõ trước khi dùng.")}`;
}
function draftNotice(d,phase) {
  const list=d.rejected[phase];
  if (!list.length) return "";
  return button(icon("alert")+" "+list.length+" ảnh nháp · Không gửi","blocked-photos",phase,"draft-alert");
}
function takeSample() {
  const d=currentDraft(),phase=state.current.phase;
  if(!d||d.done) return;
  const gps=sampleGps(d,phase);
  const photo={time:Date.now(),gps:gps.locked?null:gps};
  d.touched=true;
  if(gps.blocked) d.rejected[phase].push(photo);
  else {
    d.media[phase].push(photo);
    d[phase]=d.media[phase].length;
  }
  refreshCapture(d,phase);
  announce(gps.blocked?"Chỉ lưu ảnh nháp. "+gps.note:"Đã thêm ảnh thứ "+d[phase]);
}
function thumbs(d,phase,review=false) {
  return `<div class="thumbs">${d.media[phase].map(({gps},i)=>{
    const label=phase==="before"&&i===0?"1 · GPS":gps?.tone==="warning"?(i+1)+" · Lưu ý":i+1;
    return button(`<img src="${photoSrc(d,phase)}" alt="Xem ảnh ${i+1}"><span>${label}</span>`,
      review?"review-photo":"inspect-photo",phase+"-"+i,"thumb");
  }).join("")}</div>`;
}
function photoDetail(d,value,back) {
  const [phase,index]=value.split("-"), photo=d.media[phase][index];
  if(!photo) return;
  const gps=photo.gps;
  openSheet((phase==="after"?"Sau sửa":"Hiện trường")+" · Ảnh "+(Number(index)+1),
    `<img class="zoom" src="${photoSrc(d,phase)}" alt="Mặt đường minh họa">`+
    line("Chụp lúc",timedDate(photo.time))+hint(gps?gpsText(gps):"Dùng chung GPS với ảnh 1.")+
    (gps?.tone==="warning"?hint(gps.note):"")+hint("Ảnh mẫu minh họa các góc chụp.")+
    button("Quay lại",back?"review-back":"close-sheet","","secondary-button"));
}
function recordRow(d,source,filter="all") {
  const t=taskBy(d.id), label=d.fast?"Đã sửa nhanh":d.repair?"Đã sửa":"Đã ghi";
  return button(`<img src="${photoSrc(d,"before")}" alt=""><span class="grow">
    <span class="row-meta"><b>${types[d.type]}</b><span class="badge" data-tone="info">${label}</span></span>
    <small>${t.code} · Lỗi ${d.number} · ${d.before+d.after} ảnh</small>
    <small>${d.values.every(Boolean)?d.values.map(escapeText).join(" × ")+" cm · ":""}${timeFormat.format(d.savedAt)}</small></span>${icon("right")}`,
    "record-info",d.ref,"record-row",`data-source="${source}" data-filter="${filter}"`);
}
let reviewing;
function reviewRecord() {
  const {d,source}=reviewing, t=taskBy(d.id), anchor=d.media.before[0].gps;
  const photos=(phase,title)=>`<h3>${title} · ${d[phase]} ảnh</h3>`+thumbs(d,phase,true);
  openSheet("Lỗi "+d.number+" · "+types[d.type],
    hint(t.code+" · "+t.location)+line("Ghi nhận",timedDate(d.savedAt))+
    line("Xử lý",d.fast?"Fast Track":d.repair?"NORMAL":"Chờ PM xem xét")+
    line("Đồng bộ",syncFailed?"Lỗi gửi mẫu":"Chờ đồng bộ")+
    (d.values.every(Boolean)?line("Dài × rộng × sâu",d.values.map(escapeText).join(" × ")+" cm")+
    line("Thể tích",assessment(d).volume.toLocaleString("vi-VN",{maximumFractionDigits:10})+" m³"):"")+
    (d.note?line("Ghi chú",escapeText(d.note)):"")+
    hint("GPS ảnh 1 · "+gpsText(anchor))+
    photos("before",d.repair?"Trước sửa":"Hiện trường")+
    (d.after?photos("after","Sau sửa")+proofSummary(d):"")+
    button(source==="survey"?"Về khảo sát":"Về hàng đợi",source==="survey"?"close-sheet":"back-to-queue","all","secondary-button"));
}
function proofSummary(d) {
  if(d.fast) return hint("Fast Track · Dùng GPS ảnh đầu trước sửa.");
  const warning=d.media.after.filter(p=>p.gps.tone==="warning").length;
  return hint(warning?warning+" ảnh sau sẽ gửi kèm cảnh báo cho PM.":"Ảnh sau được kiểm tra riêng theo lỗi gốc.");
}
Object.assign(actions,{
  "gps-test"() {
    const d=currentDraft(), fresh=d.index==="new";
    openSheet("Thử vị trí GPS",hint("Dữ liệu mẫu · Thử trước khi chụp. Không dùng GPS thiết bị.")+
      gpsPresets.map(([dist,acc,label],i)=>i===7&&!fresh?"":button(`<b>${label}</b><small>${dist==null?"Chưa định vị":dist+" m · Sai số "+acc+" m"}</small>${i===d.preset?icon("check"):""}`,"set-gps",i,"sample-row")).join(""));
  },
  "set-gps"(b) {currentDraft().preset=Number(b.dataset.value);refreshForm();dismiss();},
  "blocked-photos"(b) {
    const d=currentDraft(),phase=b.dataset.value;
    openSheet("Ảnh chỉ lưu nháp",hint("Không tính vào 3 ảnh cần nộp. Kiểm tra GPS ngay tại lỗi rồi chụp lại.")+
      d.rejected[phase].map(p=>`<div class="feature"><img src="${photoSrc(d,phase)}" alt=""><div><b>${timedDate(p.time)}</b>${hint(gpsText(p.gps))}${hint(p.gps.note)}</div></div>`).join("")+
      button("Quay lại camera","close-sheet"));
  },
  "record-info"(b) {
    reviewing={d:drafts.get(b.dataset.value),source:b.dataset.source,scroll:sheet.scrollTop,filter:b.dataset.filter};
    reviewRecord();
  },
  "back-to-queue"() {queueInfo(reviewing.filter);sheet.scrollTop=reviewing.scroll;},
  "review-photo":b=>photoDetail(reviewing.d,b.dataset.value,true),
  "review-back":reviewRecord
});
