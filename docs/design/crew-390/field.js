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
    const next=drafts.get(id+"-main")?.fast?"Chụp sau sửa":t.mode==="normal"?"Chọn lỗi trong gói":t.mode==="survey"?"Ghi lỗi mới":t.mode==="field"?"Xác minh điểm":"Chụp ảnh đo";
    return button(`<span class="row-meta"><b class="task-code mono">${t.code}</b>
        <span class="badge" data-tone="${late?"danger":t.due?"warning":"neutral"}">${badge}</span></span>
      <strong>${t.title}</strong><span class="choice-place">${t.location}</span>
      <span class="choice-meta">${icon("clock")}${age}${at?" · "+timeFormat.format(at)+" "+shortDate(vietnamDay(at)):""}</span>
      <span class="row-meta"><b>${t.due?"Hạn "+timeFormat.format(t.due)+" ngày "+shortDate(vietnamDay(t.due)):"Chưa có hạn nộp"}</b>${icon("right")}</span>
      <small>${action==="detail"?(id==="046"?"Giao lại · Chỉ nhận":"Chờ nhận"):(t.status==="supplement"?"Cần sửa lại":statuses[t.status].title)+" · "+next}</small>`,
      action,id,"task-choice"+(i===0&&t.due?" first-choice":""));
  }).join("");
}
function receiving() {
  const list=pending();
  openSheet("Nhận việc",hint(online?"Hạn gần nhất xếp trước. Chọn việc để xem và nhận.":"Đang ngoại tuyến. Kết nối để nhận nhiệm vụ.")+
    (dataView().more?hint("Chỉ hiển thị phần đã tải. Xem Công việc để tải tiếp."):"")+
    (taskChoices(list,"detail")||hint(listKnown(dataView().more)?"Bạn đã xử lý hết phân công.":"Chưa tải đủ danh sách. Mở Công việc để tải lại."))+
    button(online?"Thử mất mạng":"Bật mạng mô phỏng","toggle-network","receiving","plain"));
}
function photoMenu() {
  const rows=dataView().items.filter(t=>!awaitingBundle.has(keyOf(t))&&["working","accepted","supplement"].includes(t.status));
  openSheet("Chọn việc để chụp",hint("Quá hạn trước, sau đó đến hạn gần nhất. Ảnh được lưu theo từng lỗi.")+
    (taskChoices(rows,"photo-job")||hint("Chưa có việc có thể chụp.")));
}

const gpsPresets=[
  [18,8,"Trong vùng"],[60,12,"Đúng 60 m"],[80,15,"Cần đối chiếu"],[120,20,"Đúng 120 m"],
  [132,9,"Ngoài vùng"],[18,75,"GPS yếu"],[null,null,"Mất GPS"],[10,8,"Qua đầu tuyến"]
];
let sampleNumber=0;
function sampleGps(d,phase) {
  if(phase==="after" && d.fast) return {tone:"success",title:"Dùng GPS trước sửa",note:"Fast Track · Ảnh sau chỉ ghi giờ và lần sửa.",skip:true};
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
    note:phase==="after"?"Trong 60 m · Kiểm tra riêng từng ảnh sau.":"Kiểm tra GPS mỗi ảnh. Ảnh đầu là mốc vị trí."};
}
function gpsText(g) {
  if(g.skip) return "Dùng mốc trước sửa";
  return g.accuracy==null?"Chưa có tín hiệu GPS":`${g.distance} m tới ${g.base} · Sai số ${g.accuracy} m`;
}
function gpsPanel(d,phase) {
  const g=sampleGps(d,phase), editable=!g.skip;
  const title=editable && phase==="before" && g.tone==="success"?(d.before?"GPS hợp lệ":"Ảnh đầu làm mốc"):g.title;
  const reading=gpsText(g).replace(/(\d) m\b/g,"$1\u00a0m");
  return `<section class="gps-box" data-tone="${g.tone}" aria-live="polite">
    <div class="gps-reading">
      <b>${icon(g.tone==="success"?"check":"alert")}${title}</b>
      ${g.skip?"":`<span>${reading}</span>`}
    </div>
    ${editable?button("Thử GPS","gps-test","","gps-test"):""}
    ${g.tone!=="success"||g.skip?`<small>${g.note}</small>`:""}
  </section>`;
}
function camera(d,phase) {
  const map=d.index!=="new" && !d.fast;
  return gpsPanel(d,phase)+(map?locatorView(d,phase):"")+
    '<div id="capture-body">'+captureBody(d,phase)+'</div>';
}
function refreshCapture(d,phase) {
  if (phase==="before") document.querySelector(".gps-box").outerHTML=gpsPanel(d,phase);
  const keepFocus=document.activeElement?.dataset.action==="capture";
  byId("capture-body").innerHTML=captureBody(d,phase);
  if(keepFocus) byId("capture-body").querySelector(".shutter").focus({preventScroll:true});
}
function captureBody(d,phase) {
  const n=d[phase], after=phase==="after";
  const label=after?"Sau sửa":(d.repair||assessment(d).eligible)?"Trước sửa":d.index==="new"?"Lỗi mới":isTarget(d)?"Xác minh":"Đo đạc";
  const ref=after?button(`<img src="${photoSrc(d,"before")}" alt="">Ảnh trước`,"inspect-photo","before-0","ref-shot"):"";
  const ready=validSet(d,phase);
  const replacement=state.current.retake;
  const replacing=Number.isInteger(replacement)&&Boolean(d.media[phase][replacement]);
  const full=n>=5&&!replacing;
  const preview=n?`<img src="${photoSrc(d,phase)}" alt=""><b>${n}</b>`:icon("photos");
  const progress=[1,2,3,4,5].map(i=>`<i class="${n>=i?"filled":""}"></i>`).join("");
  return `<div class="camera angle-${n%3}"><img src="${photoSrc(d,phase)}" alt="Mặt đường minh họa"><span>${label} · ${recordName(d)}</span><i></i>${ref}</div>
    <div class="capture-tray">
      <div class="capture-progress" role="status">
        <span class="capture-steps" aria-hidden="true">${progress}</span>
        <b>${n}/5 · ${replacing?"Chụp lại ảnh "+(replacement+1):ready?"Đủ ảnh":"Cần thêm "+(3-n)}</b>
        ${ready?icon("check"):""}
      </div>
      <div class="shutter-row">
        ${button(preview,"photo-tray",phase,"latest-photo",n?'aria-label="Xem '+n+' ảnh đã chụp"':'aria-label="Chưa có ảnh" disabled')}
        ${button(icon("camera"),"capture","","shutter",full?'aria-label="Đã đủ 5 ảnh" disabled':'aria-label="Chụp ảnh mẫu"')}
        ${button(icon("check")+"Dùng ảnh","use-photos","","use-selection",ready&&!replacing?"":"disabled")}
      </div>
      ${replacing?button("Giữ ảnh cũ","cancel-retake","","plain"):draftNotice(d,phase)||hint(full?"Chạm bộ ảnh bên trái để thay ảnh mờ.":n?"Chạm bộ ảnh để xem hoặc thay ảnh":"Ảnh và GPS mô phỏng")}
    </div>`;
}
function photoTray() {
  const d=currentDraft(), phase=state.current.phase;
  if(!d[phase]) return dismiss();
  openSheet("Ảnh đã chụp · "+d[phase],
    hint(recordName(d)+" · "+(phase==="after"?"Sau sửa":d.repair?"Trước sửa":"Hiện trường"))+
    thumbs(d,phase,"tray-photo")+
    (phase==="before"&&d[phase]===1?hint("Bỏ ảnh này sẽ xóa mốc GPS. Lần chụp tiếp theo sẽ lấy lại vị trí."):"")+
    button("Bỏ ảnh cuối","undo-photo","","remove-last")+
    button(d[phase]>=5?"Về máy ảnh":"Tiếp tục chụp","close-sheet","","secondary-button"));
}
function draftNotice(d,phase) {
  const list=d.rejected[phase];
  if (!list.length) return "";
  return button(icon("alert")+" "+list.length+" ảnh nháp · Không gửi","blocked-photos",phase,"draft-alert");
}
function takeSample() {
  const d=currentDraft(),phase=state.current.phase;
  if(!d||d.done) return;
  if(phase==="before"&&(d.fast||d.after)) return;
  if(phase==="after"&&(!d.repair||!validSet(d,"before"))) return;
  const index=state.current.retake;
  const replacing=Number.isInteger(index)&&Boolean(d.media[phase][index]);
  if(d[phase]>=5&&!replacing) return;
  const gps=sampleGps(d,phase);
  const photo={id:++sampleNumber,time:Date.now(),gps:gps.skip?null:gps};
  d.touched=true;
  if(gps.blocked) d.rejected[phase].push(photo);
  else {
    if(replacing) d.media[phase][index]=photo;
    else d.media[phase].push(photo);
    delete state.current.retake;
    d[phase]=d.media[phase].length;
  }
  refreshCapture(d,phase);
  announce(gps.blocked?"Chỉ lưu ảnh nháp. "+gps.note:replacing?"Đã thay ảnh "+(index+1):"Đã thêm ảnh thứ "+d[phase]);
}
function thumbs(d,phase,action="inspect-photo") {
  return `<div class="thumbs">${d.media[phase].map(({gps},i)=>{
    const label=phase==="before"&&i===0?"1 · GPS":gps?.tone==="warning"?(i+1)+" · Lưu ý":i+1;
    return button(`<img src="${photoSrc(d,phase)}" alt="Xem ảnh ${i+1}"><span>${label}</span>`,
      action,phase+"-"+i,"thumb");
  }).join("")}</div>`;
}
function photoCoordinates(d,gps,beforeRepair) {
  const positions=evidencePositions(d,gps);
  if(!positions) return hint("Chưa có tọa độ để đối chiếu.");
  const format=([lon,lat])=>lat.toFixed(6)+", "+lon.toFixed(6);
  const fresh=d.index==="new";
  const distance=fresh?"":`<b class="badge" data-tone="${gps.tone}">${gps.distance} m</b>`;
  return `<section class="photo-gps" aria-label="Đối chiếu GPS mô phỏng">
    <div class="gps-pair">
      <span>${beforeRepair?"Crew trước sửa":"Crew"}</span><span>${format(positions.crew)}</span>
      <span>${fresh?"Lỗi mới":"Lỗi gốc"}</span><span>${format(positions.defect)}</span>
    </div>${distance}
  </section>`+(gps.tone==="warning"?`<p class="photo-warning">${icon("alert")}${gps.note}</p>`:"");
}
function photoDetail(d,value,back="close-sheet") {
  const [phase,key]=value.split("-"), index=Number(key), photos=d.media[phase], photo=photos[index];
  if(!photo) return;
  const stage=phase==="after"?"Sau sửa":d.repair||d.fast?"Trước sửa":"Hiện trường";
  const src=photoSrc(d,phase);
  const reference=phase==="after"&&d.fast;
  const gps=reference?d.media.before[0]?.gps:photo.gps;
  const action=back==="review-back"?"review-photo":back==="photo-tray"?"tray-photo":"inspect-photo";
  const step=(dir,n)=>button(icon(dir),action,phase+"-"+n,"album-step",
    `aria-label="${dir==="left"?"Ảnh trước đó":"Ảnh tiếp theo"}" ${photos[n]?"":"disabled"}`);
  const frames=photos.map((_,i)=>button(`<img src="${src}" alt="">`,action,phase+"-"+i,"album-frame",
    `aria-label="Xem ảnh ${i+1}" aria-pressed="${i===index}"`)).join("");
  const previous=sheet.querySelector(".photo-view")?document.activeElement?.getAttribute("aria-label"):null;
  const album=photos.length>1?`<div class="album-nav">${step("left",index-1)}
    <div class="album-strip">${frames}</div>${step("right",index+1)}</div>`:"";
  const exit=back==="close-sheet"?"":button(icon("left")+(back==="review-back"?"Về hồ sơ lỗi":"Về bộ ảnh"),back,"","secondary-button");
  openSheet(recordName(d),
    `<div class="photo-view">
      <div class="photo-meta"><b>${stage} · Ảnh ${index+1}/${photos.length}</b><span>${timedDate(photo.time)}</span></div>
      <div class="photo-canvas">
        <div class="photo-pan"><img src="${src}" alt="${recordName(d)} · ${stage} · Ảnh mẫu ${index+1}"></div>
        ${button(icon("enlarge"),"zoom-photo","","zoom-toggle",'aria-label="Phóng to ảnh" aria-pressed="false"')}
      </div>
      ${album}
      <div class="gps-caption">${icon("pin")}GPS mẫu${gps?.accuracy!=null?" · Sai số "+gps.accuracy+" m":""}</div>
      ${photoCoordinates(d,gps,reference)}
    </div>`+(back==="photo-tray"?button(icon("camera")+" Chụp lại ảnh "+(index+1),"retake",index,"primary"):"")+exit);
  const active=sheet.querySelector('.album-frame[aria-pressed="true"]');
  if(active) {
    const strip=active.parentElement;
    strip.scrollLeft=active.offsetLeft-(strip.clientWidth-active.offsetWidth)/2;
    if(previous) {
      const same=[...sheet.querySelectorAll(".album-step:enabled")].find(b=>b.getAttribute("aria-label")===previous);
      (same||active).focus({preventScroll:true});
    }
  }
}
function recordRow(d,source,filter="all") {
  const t=taskBy(d.id), label=d.fast?"Đã sửa nhanh":d.repair?"Đã sửa":"Đã ghi";
  return button(`<img src="${photoSrc(d,"before")}" alt=""><span class="grow">
    <span class="row-meta"><b>${recordName(d)}</b><span class="badge" data-tone="info">${label}</span></span>
    <small>${t.code} · ${isTarget(d)?"Điểm":"Lỗi"} ${d.number} · ${d.before+d.after} ảnh</small>
    <small>${isCrack(d)&&d.values[0]?escapeText(d.values[0])+" m · ":d.values.every(Boolean)?d.values.map(escapeText).join(" × ")+" cm · ":""}${timeFormat.format(d.savedAt)}</small></span>${icon("right")}`,
    "record-info",d.ref,"record-row",`data-source="${source}" data-filter="${filter}"`);
}
let reviewing;
function reviewRecord() {
  const {d,source}=reviewing, t=taskBy(d.id), anchor=d.media.before[0].gps;
  const photos=(phase,title)=>`<h3>${title} · ${d[phase]} ảnh</h3>`+thumbs(d,phase,"review-photo");
  openSheet((isTarget(d)?"Điểm ":"Lỗi ")+d.number+" · "+recordName(d),
    hint(t.code+" · "+t.location)+line("Ghi nhận",timedDate(d.savedAt))+
    (isTarget(d)?line("Xác minh điểm 01",outcomes[d.outcome]):"")+
    line("Xử lý",d.fast?"Fast Track":d.repair?"NORMAL":"Chờ PM xem xét")+
    line("Đồng bộ",syncFailed?"Lỗi gửi mẫu":"Chờ đồng bộ")+
    (d.fast?line("Bắt đầu",timedDate(d.performedAt))+line("Kết thúc",timedDate(d.finishedAt)):"")+
    (isCrack(d)&&d.values[0]?line("Dài · Độ mở lớn nhất",escapeText(d.values[0])+" m · "+escapeText(d.values[1])+" mm"):d.values.every(Boolean)?line("Dài × rộng × sâu",d.values.map(escapeText).join(" × ")+" cm")+
    line("Thể tích",assessment(d).volume.toLocaleString("vi-VN",{maximumFractionDigits:10})+" m³"):"")+
    (d.note?line("Ghi chú",escapeText(d.note)):"")+
    hint("GPS ảnh 1 · "+gpsText(anchor))+
    photos("before",d.repair?"Trước sửa":"Hiện trường")+
    (d.after?photos("after","Sau sửa")+proofSummary(d):"")+
    button(source==="survey"?"Về khảo sát":"Về hàng đợi",source==="survey"?"close-sheet":"back-to-queue","all","secondary-button"));
}
function proofSummary(d) {
  if(d.fast) return hint("Fast Track · Kiểm tra GPS từng ảnh trước. Ảnh sau chỉ ghi thời gian.");
  const warning=d.media.after.filter(p=>p.gps.tone==="warning").length;
  return hint(warning?warning+" ảnh sau sẽ gửi kèm cảnh báo cho PM.":"Ảnh sau được kiểm tra riêng theo lỗi gốc.");
}
Object.assign(iconPaths,{
  enlarge:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  shrink:"M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5",
  photos:"M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm-2 12 5-5 4 4 3-3 6 6M14 9h.01M7 2h10"
});
Object.assign(actions,{
  "zoom-photo"(b) {
    const pan=b.closest(".photo-canvas").querySelector(".photo-pan");
    const zoom=pan.classList.toggle("magnified");
    b.setAttribute("aria-pressed",String(zoom));
    b.setAttribute("aria-label",zoom?"Thu nhỏ ảnh":"Phóng to ảnh");
    b.innerHTML=icon(zoom?"shrink":"enlarge");
    pan.scrollTo((pan.scrollWidth-pan.clientWidth)/2,(pan.scrollHeight-pan.clientHeight)/2);
    if(zoom) pan.scrollIntoView({block:"nearest"});
  },
  "photo-tray":photoTray,
  retake(b) {
    state.current.retake=Number(b.dataset.value);
    refreshCapture(currentDraft(),state.current.phase);
    dismiss();
  },
  "cancel-retake"() {
    delete state.current.retake;
    refreshCapture(currentDraft(),state.current.phase);
  },
  "tray-photo":b=>photoDetail(currentDraft(),b.dataset.value,"photo-tray"),
  "gps-test"() {
    const d=currentDraft(), fresh=d.index==="new";
    openSheet("Thử vị trí GPS",hint(sampleGps(d,state.current.phase).note)+hint("Dữ liệu mẫu · Không dùng GPS thiết bị.")+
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
  "review-photo":b=>photoDetail(reviewing.d,b.dataset.value,"review-back"),
  "review-back":reviewRecord
});
