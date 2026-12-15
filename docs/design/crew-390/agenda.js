"use strict";

// Dashboard counts only describe the loaded Crew list. Never infer zero from a failed page.
const needsCrew=t=>["new","accepted","working","supplement"].includes(t.status);
const modeIcon=t=>({measure:"ruler",field:"pin",survey:"map",normal:"tool"})[t.mode]||"file";
const searchKey=text=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replaceAll("đ","d");
const listKnown=more=>!more && !["loading","error"].includes(state.scenario);
function roadCrewArt() {
  return `<svg class="crew-scene" aria-hidden="true" viewBox="0 0 188 102" fill="none">
    <g class="day-sky"><circle cx="130" cy="33" r="22" fill="#fff9db"/><path d="M65 24h31m-22-5h15m65 15h27" stroke="#fff4d4" stroke-width="3" stroke-linecap="round"/></g>
    <g class="night-sky" fill="#ffedc4"><path d="M139 12a18 18 0 1 0 19 23 19 19 0 0 1-19-23"/><circle cx="68" cy="32" r="1.7"/><circle cx="116" cy="17" r="1.6"/><circle cx="176" cy="14" r="1.5"/></g>
    <path d="M0 74 63 42l35 13 45-17 14 7 31-19v57H0" fill="var(--ridge)"/>
    <path d="m15 82 52-24 40 8 45-10 36-16v47" fill="var(--bank)"/>
    <path d="M167 31 155 56h6l-10 18h32l-11-18h6zm-22 15-9 19h5l-7 11h23l-8-11h4zM42 43 26 75h33z" fill="#69402c"/>
    <path d="m0 84 188-17v35H0" fill="#5a4841"/><path d="m0 85 188-17M1 101l187-17" stroke="#fff2ce" stroke-width="2" stroke-dasharray="23 13"/>
    <g transform="translate(44 28) rotate(-4 48 36)">
      <ellipse cx="49" cy="59" rx="54" ry="4" fill="#34251d" opacity=".6"/>
      <path d="M5 47h94v7H5z" fill="#402923"/>
      <path d="M3 20h54v27H3z" fill="#dd570c"/><path d="M0 18h58v5H0zM7 26h7v17H7zm14 0h7v17h-7zm14 0h7v17h-7zm14 0h5v17h-5z" fill="#ffad42"/>
      <rect x="66" y="3" width="10" height="8" rx="3" fill="#f87416"/>
      <path d="M59 9h23l10 19 8 4v17H59z" fill="#ff921d"/>
      <path d="M65 13h14l7 15H65z" fill="#382b29"/><path d="M67 15h10l5 10H67z" fill="#fce0b6"/>
      <path d="M61 35h37v5H61z" fill="#fff4d5"/><rect x="91" y="44" width="12" height="7" rx="2" fill="#473632"/>
      ${[18,39,78].map(x=>`<circle cx="${x}" cy="51" r="11" fill="#302729"/><circle cx="${x}" cy="51" r="5" fill="#ffe0b3"/><circle cx="${x}" cy="51" r="2.5" fill="#78523c"/>`).join("")}
    </g>
    <path d="m151 94 8-25h4l8 25z" fill="#ff781c"/><path d="M156 81h10l2 6h-14z" fill="#fff3db"/><rect x="148" y="93" width="26" height="4" rx="2" fill="#392b28"/>
  </svg>`;
}
function renderAgenda(rows,items,more) {
  const known=listKnown(more), n=rows.filter(t=>t.status==="completed").length;
  const label=state.scope.kind==="date" && state.scope.day===today?"Tiến độ hôm nay":scopeLabel();
  const subset=["overdue","undated"].includes(state.scope.kind);
  const value=known?subset?`<b>${rows.length}</b> việc cần làm`:rows.length?`<b data-testid="progress-value">${n}/${rows.length}</b> hoàn thành`:"Chưa có việc":
    more?"Đã tải "+rows.length+" việc":state.scenario==="error"?"Chưa có dữ liệu":"Đang tải…";
  byId("agenda-progress").innerHTML=`<div class="agenda-overview"><h2>${label}</h2><div>${value}</div>
    ${known&&!subset&&rows.length?`<progress value="${n}" max="${rows.length}" aria-label="Tiến độ"></progress>`:""}</div>${roadCrewArt()}`;
  const count=items.filter(t=>t.status==="new").length;
  byId("waiting-count").hidden=!known||!count;
  byId("waiting-count").textContent=count;
}
function renderInbox(items,more) {
  const inbox=byId("task-inbox"), rows=items.filter(t=>t.status==="new").sort((a,b)=>(a.due??Infinity)-(b.due??Infinity));
  const next=rows[0]?.due;
  const incomplete=items.find(t=>awaitingBundle.has(keyOf(t)));
  if(incomplete) {
    inbox.innerHTML=button(`<span class="glyph">${icon("saved")}</span><span class="grow"><b>Tiếp tục tải dữ liệu</b>
      <small>${incomplete.code} · Chưa sẵn sàng ngoại tuyến</small></span>${icon("right")}`,"prepare-kit",keyOf(incomplete),"panel item intake");
    return;
  }
  inbox.innerHTML=rows.length?button(`<span class="glyph">${icon("inbox")}</span><span class="grow">
    <b>${listKnown(more)?rows.length+" việc chờ nhận":"Có việc chờ nhận"}</b>
    <small>${next?"Hạn gần nhất · "+timeFormat.format(next)+" ngày "+shortDate(vietnamDay(next)):"Chưa có hạn nộp"}</small></span>${icon("right")}`,"receiving","","panel item intake"):"";
}

// Newly accepted tasks need their own device bundle. Existing accepted fixtures start prepared.
const awaitingBundle=new Set();
const outcomes={CONFIRMED:"Có hư hỏng",NO_DEFECT:"Không có hư hỏng",INSUFFICIENT:"Chưa đủ căn cứ"};
const isTarget=d=>d?.verificationTargetId!=null;
const recordName=d=>isTarget(d)&&!d.fast&&!d.evaluateFast?outcomes[d.outcome]||"Điểm xác minh":types[d.type];
function taskHeader(t) {
  return `<div class="assignment-header"><span class="glyph">${icon(modeIcon(t))}</span>
    <div><small>${modes[t.mode]||"Lịch sử"}</small><strong>${t.title}</strong>
    ${t.location?hint(t.location):""}</div></div>`;
}
function taskFacts(t) {
  const id=keyOf(t), editable=["working","accepted","supplement"].includes(t.status);
  const late=t.due && t.due<Date.now() && needsCrew(t);
  return `<div class="task-facts">${line("Trạng thái",statusBadge(t))}
    ${assignedAt(t)?line("Giao lúc",timedDate(assignedAt(t))):""}
    ${line(late?"Quá hạn":"Hạn nộp",`<span class="${late?"late":""}">${t.due?timedDate(t.due):"Chưa có hạn"}</span>`)}
    ${editable?line("Ngoại tuyến",awaitingBundle.has(id)?"Chưa tải đủ":'<span class="available">Sẵn sàng · V1</span>'):""}</div>`+
    (late?hint("Vẫn có thể nộp kết quả. Thời gian trễ sẽ được ghi nhận."):"");
}
function referenceButton(t,returnTo) {
  if(!["measure","field"].includes(t.mode)||awaitingBundle.has(keyOf(t))) return "";
  return button(`<img src="${photoFor(t)}" alt=""><span class="grow"><b>Ảnh đối chiếu</b><small>PM gửi · Không tính vào bộ ảnh</small></span>${icon("enlarge")}`,
    "reference",keyOf(t),"reference-link",`data-return="${returnTo}"`);
}
function prepareBundle(id) {
  if(!awaitingBundle.has(id)) return detail(id);
  const t=taskBy(id);
  openSheet("Chuẩn bị ngoại tuyến",taskHeader(t)+
    `<div class="prep-list">${[["checkCircle","Đã nhận nhiệm vụ"],["map","Tuyến và điểm được giao"],["book","Chính sách lúc giao"],...(t.mode==="survey"?[]:[["camera","Ảnh đối chiếu của PM"]])].map(([sym,text],i)=>`<div>${icon(sym)}<b>${text}</b>${i?icon("saved"):icon("check")}</div>`).join("")}</div>`+
    hint(online?"Tải đủ dữ liệu trước khi ra hiện trường.":"Đã nhận việc. Kết nối lại để tiếp tục tải dữ liệu.")+
    primary(icon("saved")+"Tải dữ liệu mẫu","download-kit",id,!online)+
    button(online?"Thử mất mạng":"Bật mạng mô phỏng","kit-network",id,"plain"));
}
function verificationPanel(d) {
  const options=Object.entries(outcomes).map(([key,name])=>button(icon(d.outcome===key?"checkCircle":"pin")+name,
    "outcome",key,"outcome",`aria-pressed="${key===d.outcome}"`)).join("");
  return panel("Xác minh điểm 01",hint("Kết quả gắn đúng điểm PM giao (M07 FIELD gửi outcome; NORMAL gửi round + verificationTargetId, không trộn hai nhánh).")+routePreview(taskBy(d.id),"Km05+480")+referenceButton(taskBy(d.id),"form")+
    `<div class="outcomes" role="group" aria-label="Kết quả xác minh">${options}</div>`);
}
function recordSteps(steps,current) {
  return `<ol class="prep-list" aria-label="Tiến độ">${steps.map((step,i)=>`<li class="${i===current?"current-step":""}" ${i===current?'aria-current="step"':""}>${icon(i<current?"checkCircle":i===current?"clock":"file")}<b>${step}</b></li>`).join("")}</ol>`;
}
// Isolated readback simulation. Never change the queue or claim that a server accepted it.
function receiptDemo(id,phase="source") {
  const rows=queuedFor(id), task=taskBy(id), normal=task.mode==="normal";
  const photoCount=rows.reduce((n,d)=>n+(d.before||0)+(d.after||0),0);
  const closed=task.status==="queued";
  const stages=photoCount?["Xác nhận nguồn ảnh","Tải và kiểm tra "+photoCount+" ảnh","Đối chiếu từng kết quả"]:[];
  if(closed) stages.push(normal?"Nộp gói NORMAL":"Kết thúc nhiệm vụ");
  const index=photoCount?({source:0,media:1,results:2,retry:2,unknown:2,done:stages.length})[phase]:phase==="done"?1:0;
  const next=(label,value,css="primary")=>button(label,"receipt",id,css,`data-phase="${value}"`);
  const info={
    source:["Chờ xác nhận nguồn ảnh","Chỉ tải ảnh khi đã nhận được biên nhận nguồn.","Giả lập đã xác nhận","media"],
    media:["Đang kiểm tra tệp","Ảnh tải xong vẫn cần được xác minh trước khi gửi kết quả.","Giả lập ảnh đã xác minh","results"],
    results:["Đối chiếu từng dòng","Chỉ chốt khi đủ kết quả của nhiệm vụ.","Giả lập đã nhận đủ","done"],
    retry:["Một dòng cần gửi lại","Tệp chưa sẵn sàng. Giữ nguyên các dòng đã nhận, chỉ thử lại dòng bị lỗi.","Kiểm tra lại tệp","results"],
    unknown:["Chưa nhận được phản hồi","Tra tiến độ để tránh gửi trùng kết quả.","Tra tiến độ mẫu","results"],
    zero:["Không phát hiện lỗi","Kết thúc khảo sát mà không gửi ảnh hoặc tạo lỗi giả.","Giả lập kết thúc","done"],
    done:[closed?normal?"Đã nộp gói NORMAL (M10)":"Đã kết thúc mẫu":"Đã nhận các dòng mẫu",closed?normal?"Đã nộp đúng requiredResultIds của vòng hiện hành (M08/M10). Chờ PM duyệt và Supervisor xác nhận W31 trước khi mở khóa tuyến.":"Đã đối chiếu đủ kết quả.":"Chuyến vẫn mở, tiếp tục làm các mục còn lại."]
  };
  const [title,note,label,value]=info[!photoCount&&phase!=="done"?"zero":phase];
  openSheet("Thử luồng đồng bộ",hint(task.code+" · Mô phỏng riêng, hàng đợi được giữ nguyên.")+
    recordSteps(stages,index)+`<h3>${title}</h3>`+hint(note)+
    (phase==="results"||phase==="retry"?rows.filter(d=>!d.summary).map((d,i)=>line(recordName(d),!i&&phase==="retry"?"Chờ tệp":"Đã nhận")).join(""):"")+
    (label?next(label,value):"")+(phase==="results"?next("Thử lỗi một dòng","retry","secondary-button")+next("Thử mất phản hồi","unknown","secondary-button"):"")+
    button("Về hàng đợi","queue-info","all","plain"));
}
Object.assign(actions,{
  method(b) {
    const d=drafts.get(b.dataset.value);
    if(!d?.repair || d.fast) return;
    const method=d.id==="038"?"Xử lý lại mép vết nứt còn hở":d.type===0?"Vá cục bộ ổ gà":"Xử lý "+types[d.type].toLowerCase();
    openSheet("Phương án được giao",taskHeader(taskBy(d.id))+
      line("Vị trí","Lỗi "+(Number(d.index)+1)+" · "+types[d.type])+
      line("Vòng sửa",d.id==="038"?2:1)+
      panel("Phương án mẫu",hint(method))+hint("Ghi nhận 3–5 ảnh trước và 3–5 ảnh sau tại đúng vị trí.")+
      button("Về hồ sơ sửa chữa","close-sheet"));
  },
  "prepare-kit":b=>prepareBundle(b.dataset.value),
  "kit-network"(b) { online=!online; renderContents(); prepareBundle(b.dataset.value); },
  "download-kit"(b) {
    const id=b.dataset.value;
    if(!online||!awaitingBundle.delete(id)) return;
    record(id,"Đã tải dữ liệu ngoại tuyến · V1");
    renderContents();
    detail(id);
  },
  reference(b) {
    const t=taskBy(b.dataset.value);
    openSheet("Ảnh đối chiếu",`<img class="pm-photo" src="${photoFor(t)}" alt="Ảnh tham chiếu mẫu">`+
      hint(t.code+" · "+t.location)+hint("Ảnh PM gửi để nhận diện vị trí. Hãy chụp bộ ảnh hiện trường riêng.")+
      button("Quay lại",b.dataset.return==="detail"?"detail":"close-sheet",keyOf(t)));
  },
  "evaluate-fast"() {
    const d=currentDraft();
    if(!isTarget(d)||d.outcome!=="CONFIRMED"||d.done||d.repair) return;
    d.evaluateFast=true;
    refreshForm();
    byId("defect-type").focus();
  },
  outcome(b) {
    const d=currentDraft();
    if(!isTarget(d)||d.done||d.repair||d.outcome===b.dataset.value) return;
    d.outcome=b.dataset.value;
    d.evaluateFast=false;
    d.touched=true;
    d.checks={};
    d.values=["","",""];
    refreshForm();
    document.querySelector('.outcome[aria-pressed=true]').focus({preventScroll:true});
  },
  receipt:b=>receiptDemo(b.dataset.value,b.dataset.phase)
});

function stepSummary(d) {
  return `<div class="photo-stages">${["before","after"].map((key,i)=>`<div class="${validSet(d,key)?"available":""}">
    <span>${icon(validSet(d,key)?"checkCircle":"camera")}${i?"Sau sửa":"Trước sửa"}</span>
    <b>${d[key]} ảnh</b><progress aria-label="${i?"Sau sửa":"Trước sửa"}" max="3" value="${Math.min(3,d[key])}"></progress></div>`).join("")}</div>`;
}

function routePreview(t,label=t.location) {
  return `<button type="button" class="repair-map route-preview" data-action="map" data-value="${keyOf(t)}" aria-label="Mở bản đồ ${label}">
    <span id="repair-map" aria-hidden="true"></span>
    <span class="repair-place">${icon("pin")}${label}</span>
    <span class="repair-expand">${icon("enlarge")}Bản đồ</span>
  </button>`;
}
