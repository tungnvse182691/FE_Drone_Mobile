"use strict";

// Local preview only. No browser permissions, transport, or application storage.
Object.assign(iconPaths, {
  grid:"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  map:"m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15",
  plus:"M5 12h14m-7-7v14", arrow:"m3 10 18-7-7 18-3-8-8-3Z",
  wifi:"M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4h.01",
  ruler:"M3 16 16 3l5 5L8 21zM7 12l2 2m1-5 2 2m1-5 2 2",
  tool:"M14 4a5 5 0 0 0-5 6L3 16a3 3 0 0 0 5 5l6-6a6 6 0 0 0 7-7l-4 4-4-4 4-4Z"
});
const titles = {
  home:"Trang chủ", tasks:"Công việc", receiving:"Nhận việc", "wo-detail":"Chi tiết nhiệm vụ",
  notifications:"Thông báo", navigation:"Chỉ đường", "task-map":"Bản đồ nhiệm vụ",
  "report-defect":"Lỗi mới", "field-discovery":"Khảo sát tuyến", "field-review":"Đo và đánh giá",
  viewfinder:"Chụp bằng chứng", progress:"Tiến độ sửa chữa", complete:"Xác nhận hoàn thành",
  "repair-correction":"Yêu cầu sửa lại", "execution-timeline":"Nhật ký thực hiện",
  sync:"Đồng bộ", "sync-details":"Chi tiết đồng bộ", profile:"Hồ sơ"
};
const tabs = ["home", "tasks", "sync", "profile"];
const types = ["Ổ gà","Nứt dọc","Nứt ngang","Nứt xiên","Nứt da cá sấu","Vị trí đã vá sửa"];
const drafts = new Map();
const queue = [];
const activeTrips = new Set();
let syncFailed = false;
const events = new Map();
const read = new Set();
let online = true;
let toastTimer;
const keyOf = task => task.code.slice(-3);
const taskBy = id => buildDemoTasks(today).find(t => keyOf(t) === id || t.id === id);
const photoFor = t => t.mode === "normal" ? "repair.jpg" : t.mode === "survey" ? "road.jpg" : "crack.jpg";
const button = (label, action, value = "", css = "secondary-button", extra = "") =>
  actionButton(label, action, css, `data-value="${value}" ${extra}`);
const primary = (label, action, value, disabled = false) =>
  button(label, action, value, "primary", disabled ? "disabled" : "");
const hint = text => `<p class="hint">${text}</p>`;
const panel = (title, body) => `<section class="panel block">${title ? `<h2>${title}</h2>` : ""}${body}</section>`;
const line = (label, value) => `<div class="line"><span>${label}</span><strong>${value}</strong></div>`;
const item = (symbol, title, subtitle, action, value) => button(
  `<span class="glyph">${icon(symbol)}</span><span class="grow"><b>${title}</b><small>${subtitle}</small></span>${icon("right")}`,
  action, value, "item");
const escapeText = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const currentDraft = () => drafts.get(state.current.ref);
const newRef = id => id+"-new-"+queuedFor(id).filter(d=>d.index==="new").length;
const pending = () => buildDemoTasks(today).filter(t=>t.status==="new");
function toast(text) {
  const el = byId("toast");
  clearTimeout(toastTimer);
  el.hidden = false;
  el.textContent = text;
  announce(text);
  toastTimer = setTimeout(()=>{el.hidden=true;}, 2600);
}

function renderSummary(items, more, now) {
  const active = items.filter(t=>statuses[t.status].group==="active");
  const metric = (label, action, count) => button(`<b>${more || ["loading","error"].includes(state.scenario) ? "–" : count}</b>${label}`,action,"","stat",
    `aria-pressed="${action === "today" ? state.scope.kind==="date" && state.scope.day === today : state.scope.kind===action}"`);
  byId("summary").innerHTML = metric("Hôm nay","today",items.filter(t=>t.due && vietnamDay(t.due)===today && ["done","active"].includes(statuses[t.status].group)).length)
    +metric("Quá hạn","overdue",active.filter(t=>t.due && t.due<now).length)
    +metric("Chưa có hạn","undated",active.filter(t=>!t.due).length);
}

function continuations() {
  const rows = [];
  for (const d of drafts.values()) {
    if (d.done || !d.touched || changes.get(d.id)==="queued") continue;
    const step = d.repair ? (d.before<3?"Ảnh trước sửa":d.after<3?"Ảnh sau sửa":"Xác nhận") :
      d.index==="new"?"Lỗi mới":"Đo và đánh giá";
    rows.push({id:d.id, label:step+" · "+types[d.type], action:"repair", value:d.ref});
  }
  for (const id of activeTrips) {
    if (changes.get(id)==="queued" || rows.some(r=>r.id===id)) continue;
    const survey = taskBy(id).mode==="survey";
    rows.push({id, label:survey?"Khảo sát tuyến":"Tiến độ sửa chữa", action:survey?"work":"package", value:id});
  }
  return rows;
}
function renderDock(tab) {
  const rows=continuations(), bar=byId("local-draft");
  bar.hidden = !tab || !rows.length;
  if (!bar.hidden) {
    const one=rows.length===1;
    bar.innerHTML=`<span><b>${one?taskBy(rows[0].id).code:rows.length+" việc đang dở"}</b><small>${one?rows[0].label:"Chọn việc để tiếp tục"}</small></span><strong>Tiếp tục</strong>`;
  }
  const badge=byId("queue-count");
  badge.hidden=!queue.length;
  badge.textContent=queue.length>99?"99+":String(queue.length);
  badge.classList.toggle("failed",syncFailed);
  badge.closest("button").setAttribute("aria-label","Đồng bộ"+(queue.length?`, ${queue.length} mục đang chờ${syncFailed?", có lỗi":""}`:""));
}
function selectTab(screen) {
  if (state.current.screen===screen) {
    if (sheet.open) dismiss();
    window.scrollTo(0,0);
    return;
  }
  show({screen,top:state.scroll[screen]||0});
}
function renderContents() {
  renderHome();
  renderTasks();
  const {screen, id} = state.current;
  const tab = tabs.includes(screen);
  byId("page-title").textContent = screen === "home" ? "Chào Minh!" : titles[screen];
  const date = (weekday(today)===6 ? "Chủ nhật" : weekdays[weekday(today)]) + ", " + shortDate(today);
  byId("subhead").textContent = (id ? taskBy(id).code : date) + " · " + (online ? "Bản mẫu" : "Mẫu ngoại tuyến");
  document.body.dataset.screen = screen;
  document.querySelector(".topbar [data-action=notices]").hidden = !tab;
  byId("go-back").hidden = tab;
  const activeTab = tab ? screen : "tasks";
  document.querySelector(".dock").hidden = ["viewfinder", "task-map"].includes(screen);
  byId("theme-toggle").hidden = !tab;
  for (const el of main.querySelectorAll(".screen")) el.hidden = el.id !== (["home","tasks"].includes(screen) ? screen : "workspace");
  for (const el of document.querySelectorAll(".dock button")) {
    if (el.dataset.value === activeTab) el.setAttribute("aria-current","page");
    else el.removeAttribute("aria-current");
  }
  refreshForm();
  renderDock(tab);
}

function show(next, push = true) {
  if (tabs.includes(state.current.screen)) state.scroll[state.current.screen]=window.scrollY;
  if (["field-discovery","progress"].includes(next.screen)) activeTrips.add(next.id);
  if (push) {
    // Count the consecutive pages for this job, excluding temporary dialogs.
    next.jobDepth = next.id && state.current.id === next.id ? (state.current.jobDepth || 0) + 1 : 0;
    // Replace a temporary sheet entry when going forward, so Back skips the picker.
    if (sheet.open && next.screen==="task-map" && byId("sheet-title").textContent===taskBy(next.id).code) {
      sheet.close();
      history.replaceState({...state.current,top:window.scrollY,detailId:next.id},"");
      history.pushState(next,"");
    } else if (sheet.open) {
      sheet.close();
      history.replaceState(next,"");
    } else {
      history.replaceState({...state.current,top:window.scrollY},"");
      history.pushState(next,"");
    }
  }
  state.current = next;
  byId("toast").hidden = true;
  renderContents();
  byId("page-title").focus({preventScroll:true});
  window.scrollTo(0,next.top || 0);
}
function dismiss() {
  if (sheet.open) history.back();
}
let returnTarget;
function leaveJobPages(next, message) {
  const steps = (state.current.jobDepth || 0) + Number(sheet.open);
  if (sheet.open) sheet.close();
  const replaceJob = () => {
    history.replaceState(next, "");
    show(next, false);
    if (message) toast(message);
  };
  if (!steps) return replaceJob();
  returnTarget = replaceJob;
  history.go(-steps);
}
sheet.addEventListener("cancel", e=>{e.preventDefault(); dismiss();});
sheet.addEventListener("click", e=>{
  const rect = sheet.getBoundingClientRect();
  if (e.target===sheet && (e.clientY<rect.top || e.clientX<rect.left || e.clientX>rect.right)) dismiss();
});
window.addEventListener("popstate", e=>{
  if (returnTarget) {
    const resolve = returnTarget;
    returnTarget = null;
    return resolve();
  }
  if (sheet.open) {
    sheet.close();
    if (sheetOpener?.isConnected) sheetOpener.focus({preventScroll:true});
    return;
  }
  const next = e.state || {screen:"home"};
  if (next.detailId) {
    const {detailId,...parent}=next;
    show(parent,false);
    history.replaceState({...parent,overlay:true},"");
    detail(detailId,true);
    return;
  }
  const old = drafts.get(next.ref);
  if (next.ref && !old) { show({screen:"home"},false); return; }
  if (old?.done || (next.id && changes.get(next.id)==="queued")) {
    if (next.id && changes.get(next.id)!=="queued") {
      const mode=taskBy(next.id).mode;
      const parent=mode==="survey" ? "field-discovery" : mode==="normal" ? "progress" : "field-review";
      show({screen:parent,id:next.id,ref:parent==="field-review"?draftFor(next.id).ref:undefined},false);
    } else show({screen:"tasks"},false);
    history.replaceState(state.current,"");
    return;
  }
  if (old?.fast && ["field-review","report-defect"].includes(next.screen)) {
    if (old.after) {
      show({screen:"complete",id:old.id,ref:old.ref},false);
      history.replaceState(state.current,"");
      return;
    }
    old.fast=false;
    old.repair=false;
  }
  if (next.overlay) { history.back(); return; }
  show(next,false);
});
function picker() {
  const groups = [
    ["Tổng quan",["home","tasks","receiving","wo-detail","notifications"]],
    ["Hiện trường",["navigation","task-map","field-discovery","report-defect","field-review","viewfinder"]],
    ["Sửa chữa",["progress","complete","repair-correction","execution-timeline"]],
    ["Thiết bị",["sync","sync-details","profile"]]
  ];
  openSheet("Màn hình Crew",hint("18 mục minh họa · Tải lại để bắt đầu lại.")+
    `<div class="pair">${button(icon("flask")+" Dữ liệu","scenarios")}${button(icon("moon")+" Sáng / tối","theme")}</div>`+
    groups.map(([group,keys])=>`<h3>${group}</h3><div class="choices">${keys.map(k=>button(titles[k],"jump",k,"choice")).join("")}</div>`).join(""));
}
function detail(id,restore=false) {
  const t=taskBy(id);
  const editable = ["working","accepted","supplement"].includes(t.status);
  const heading = `<div class="feature"><img src="${photoFor(t)}" alt=""><div><strong>${t.title}</strong>${hint(t.location)}</div></div>`;
  let controls="";
  if (t.status==="new") {
    controls = hint(online ? "Nhận khi có mạng. Sau đó bạn có thể làm ngoại tuyến." : "Cần kết nối mạng để nhận nhiệm vụ.")+
      primary("Nhận nhiệm vụ","accept",id,!online)+(id==="046"?hint("Phân công thay thế · Chỉ nhận việc."):button("Từ chối","decline",id,"plain",online?"":"disabled"));
  } else if (editable) {
    const label = t.status==="supplement" ? "Xem yêu cầu sửa lại" : t.mode==="survey" ? "Mở chuyến khảo sát" : t.mode==="normal" ? "Xem gói sửa chữa" : "Đo tại hiện trường";
    controls = primary(label,"work",id)+`<div class="pair">${button(icon("map")+" Bản đồ","map",id)}${button(icon("clock")+" Nhật ký","timeline",id)}</div>`;
  } else if (t.status==="queued") controls = primary("Xem hàng đợi","nav","sync");
  else if (t.status!=="rejected") controls = button("Xem nhật ký","timeline",id);
  openSheet(t.code,heading+line("Trạng thái",statusBadge(t))+line("Công việc",modes[t.mode] || "Lịch sử")+
    line("Hạn nộp", t.due ? timedDate(t.due) : "Chưa có hạn")+controls,restore);
}
function receiving() {
  const list = pending();
  openSheet("Nhận việc",hint(online?"Chọn nhiệm vụ để xem phân công.":"Đang ngoại tuyến. Kết nối để nhận việc.")+
    (list.map(t=>item("inbox",t.code+" · "+modes[t.mode], t.location,"detail",keyOf(t))).join("") || hint("Bạn đã xử lý hết phân công."))+
    button(online?"Thử mất mạng":"Bật mạng mô phỏng","toggle-network","receiving","plain"));
}
function notices() {
  const notes = [["044","Phân công khảo sát"],["038","PM yêu cầu sửa lại"],["042","Hồ sơ đang chờ duyệt"]];
  openSheet("Thông báo",notes.map(([id,text])=>item(read.has(id)?"check":"bell",text,taskBy(id).code+" · "+statuses[taskBy(id).status].title,"notice",id)).join("")+
    button("Đánh dấu đã đọc tất cả","mark-read","","plain"));
}
function timeline(id) {
  const t=taskBy(id);
  const steps = ["PM giao nhiệm vụ"];
  if (!["new","rejected","cancelled"].includes(t.status)) steps.push("Crew nhận việc và tải chính sách");
  if (t.status==="supplement" || id==="038") steps.push("PM yêu cầu sửa lại");
  steps.push(...(events.get(id)||[]));
  if (["rejected","cancelled","submitted","completed"].includes(t.status)) steps.push(statuses[t.status].title);
  openSheet("Nhật ký thực hiện",hint(t.code+" · "+t.location)+`<ol class="timeline">${steps.map(s=>`<li>${s}</li>`).join("")}</ol>`);
}
function correction() {
  openSheet("Yêu cầu sửa lại",hint("FIELD-038 · Tuyến N7 · Km00+260")+
    panel("Nứt ngang","PM ghi nhận phần mép còn hở. Xử lý lại đúng vị trí đã đánh dấu theo phương án của gói NORMAL.")+
    primary("Mở gói sửa lại","package","038")+button("Xem nhật ký","timeline","038","plain"));
}
function record(id,text) {
  if (!events.has(id)) events.set(id,[]);
  events.get(id).push(text);
}
function draftFor(id, index="main") {
  const ref = index==="new" ? newRef(id) : id+"-"+index;
  if (!drafts.has(ref)) {
    const type = index==="new" ? 0 : id==="041" ? 3 : id==="038" ? 2 : id==="046" ? 1 : 0;
    drafts.set(ref,{id,ref,index,type,values:["","",""],note:"",checked:false,before:0,after:0,done:false,repair:taskBy(id).mode==="normal" && index!=="new"});
  }
  return drafts.get(ref);
}
function resume(d) {
  if(d.done) return show({screen:"sync"});
  const screen = d.repair ? "complete" : d.index==="new" ? "report-defect" : "field-review";
  show({screen, id:d.id, ref:d.ref});
}
function start(id) {
  const t=taskBy(id);
  if (t.status==="supplement") return correction();
  if (t.mode==="survey") return show({screen:"field-discovery",id});
  if (t.mode==="normal") return show({screen:"progress",id});
  resume(draftFor(id));
}
function photoMenu() {
  const editable = buildDemoTasks(today).filter(t=>["working","accepted","supplement"].includes(t.status));
  openSheet("Chọn việc để chụp",hint("Ảnh mẫu được lưu theo từng lỗi trong phiên xem thử.")+
    (editable.map(t=>item("camera",t.code+" · "+modes[t.mode],t.location,"photo-job",keyOf(t))).join("") || hint("Chưa có việc có thể chụp.")));
}
const bundle = id => id==="038" ? ["Nứt ngang"] : ["Ổ gà","Nứt ngang","Nứt dọc"];
const queuedFor = id => queue.filter(d=>d.id===id);
function survey(t) {
  const id=keyOf(t), rows=queuedFor(id);
  return panel(t.location, hint("Khảo sát cả tuyến bảo hành. Có thể kết thúc khi không phát hiện lỗi.")+
    line("Lỗi đã ghi nhận",rows.length)+button(icon("map")+" Bản đồ tuyến","map",id,"plain"))+
    panel("Ghi nhận hiện trường",rows.map(d=>line(types[d.type],d.fast?"Đã sửa nhanh":"Đã ghi")).join("")+
      button(icon("plus")+" Ghi lỗi mới","discover",id,"dashed"))+
    primary("Kết thúc chuyến","end-survey",id);
}
function progress(t) {
  const id=keyOf(t), labels=bundle(id);
  const count=labels.filter((_,i)=>draftFor(id,String(i)).done).length;
  return panel(t.location,line("Đã xử lý",`${count}/${labels.length} lỗi`)+`<progress value="${count}" max="${labels.length}"></progress>`+
    hint("PM xem xét khi đủ toàn bộ gói NORMAL.")+button(icon("map")+" Xem vị trí lỗi","map",id,"plain"))+
    panel("Lỗi cần sửa",labels.map((label,i)=>{
      const d=draftFor(id,String(i));
      d.type=types.indexOf(label);
      return item(d.done?"check":"tool",`${i+1}. ${label}`,d.done?"Đã ghi vào gói":`${d.before} ảnh trước · ${d.after} ảnh sau`,d.done?"queue-info":"repair",d.ref);
    }).join("")) + button(icon("plus")+" Báo lỗi mới","discover",id,"dashed")+
    (count===labels.length ? primary("Đưa gói vào hàng đợi","finish-package",id) : button("Xem nhật ký","timeline",id,"plain"));
}

// Policy values are illustrative only. They are never written to an application contract.
function assessment(d) {
  const numbers=d.values.map(v=>Number(v.trim().replace(",",".")));
  const valid=d.values.every(v=>/^\d+(?:[.,]\d{1,3})?$/.test(v.trim())) && numbers.every(n=>Number.isFinite(n)&&n>0 && n<=10000);
  const volume=numbers.reduce((a,b)=>a*b,1)/1e6;
  const eligible=valid && d.type===0 && d.checked && numbers.every((v,i)=>v<=[50,40,5][i]) && volume<=0.008;
  return {valid,eligible,volume};
}
function updateMeasure(d) {
  const {valid,eligible,volume}=assessment(d);
  byId("volume-value").textContent=valid ? volume.toLocaleString("vi-VN",{maximumFractionDigits:10})+" m³" : "—";
  byId("result").textContent=!valid ? "Nhập số đo dương theo cm, tối đa 3 số thập phân." : eligible ? "Đạt Fast Track · Có thể sửa ngay." :
    d.type===0 && !d.checked ? "Kiểm tra điều kiện kỹ thuật để xét sửa nhanh." : "Chuyển PM xem xét theo quy trình thường.";
  byId("fast").hidden=!eligible;
  byId("fast").disabled=d.before<3;
  byId("save-measure").disabled=!valid||d.before<3;
}
function evidence(d, phase, title) {
  const n=d[phase];
  return `<div class="proof"><div class="section-top"><h3>${title}</h3><b>${n}/3${n>3?" ảnh":""}</b></div>
    ${n ? thumbs(d,phase) : ""}
    ${button(icon("camera")+(n?" Chụp thêm":" Chụp tại hiện trường"),"camera",phase,"dashed")}</div>`;
}
function measure(d) {
  const fresh=d.index==="new";
  const fields=["Dài","Rộng","Sâu"].map((label,i)=>`<label>${label} (cm)<input data-size="${i}" inputmode="decimal" maxlength="10" placeholder="0" value="${escapeText(d.values[i])}"></label>`).join("");
  const type=fresh ? `<label>Loại lỗi<select id="defect-type">${types.map((v,i)=>`<option value="${i}" ${i===d.type?"selected":""}>${v}</option>`).join("")}</select></label>
    <label>Ghi chú<input id="note" maxlength="160" value="${escapeText(d.note)}" placeholder="Vị trí, dấu hiệu nhận biết"></label>` :
    `<div class="feature"><img src="${photoFor(taskBy(d.id))}" alt=""><div><strong>${types[d.type]}</strong>${hint(taskBy(d.id).location)}</div></div>`;
  return panel("", type+`<div class="sizes">${fields}</div>`+line("Thể tích tự tính",'<output id="volume-value">—</output>')+
    `<details><summary>Chính sách Fast Track mẫu</summary>${hint("Ổ gà · Dài ≤ 50 cm, rộng ≤ 40 cm, sâu ≤ 5 cm và thể tích ≤ 0,008 m³. Ngưỡng minh họa của nhiệm vụ.")}</details>
    <label class="check"><input id="check" type="checkbox" ${d.checked?"checked":""}>Đã kiểm tra nền ổn định và đủ điều kiện thi công theo chính sách mẫu.</label>
    <p id="result" class="hint" aria-live="polite"></p>`)+
    panel("",evidence(d,"before","Ảnh đo · tối thiểu 3")+hint("Dùng lại bộ ảnh này nếu sửa ngay."))+
    `<button class="primary" id="fast" data-action="fast" hidden>Sửa nhanh tại chỗ</button>
    <button class="secondary-button" id="save-measure" data-action="save-measure">Lưu kết quả đo</button>`+
    (!fresh?button(icon("plus")+" Báo lỗi mới","discover",d.id,"plain"):"");
}
function completion(d) {
  const ready=d.before>=3 && d.after>=3;
  return panel(types[d.type],hint(d.fast?"Fast Track · Dùng lại ảnh vừa đo.":"NORMAL · Thực hiện theo phương án PM đã giao.")+
    (d.fast ? thumbs(d,"before") : evidence(d,"before","Trước sửa"))+
    (d.before>=3 ? evidence(d,"after","Sau sửa") : hint("Chụp đủ 3 ảnh trước khi sửa."))+
    line("Vị trí mẫu", "Cách điểm gốc 18 m"))+
    hint("Cần ít nhất 3 ảnh trước và 3 ảnh sau. Kiểm tra độ rõ trước khi xác nhận.")+
    primary("Xác nhận hoàn thành","finish",d.ref,!ready);
}
function photoSrc(d,phase) {
  return phase==="after"?"repair.jpg":d.type===0?"road.jpg":"crack.jpg";
}
function thumbs(d,phase) {
  const n=d[phase];
  return `<div class="thumbs">${Array.from({length:n},(_,i)=>button(
    `<img src="${photoSrc(d,phase)}" alt="Xem ảnh mẫu ${i+1}"><span>${i+1}</span>`,
    "inspect-photo",phase+"-"+i,"thumb")).join("")}</div>`;
}
function camera(d,phase) {
  const n=d[phase];
  const label=phase==="after"?"Sau sửa":d.repair?"Trước sửa":"Đo đạc";
  return `<div class="camera angle-${n%3}"><img src="${photoSrc(d,phase)}" alt="Ảnh mặt đường minh họa"><span>${label} · ${types[d.type]}</span><i></i></div>
    <div class="section-top"><b>${n} ảnh · cần ít nhất 3</b>${button("Chụp lại","undo-photo","","plain",n?"":"disabled")}</div>
    <div class="shutter-row">${button("Quay lại","back","","plain")}${button(icon("camera"),"capture","","shutter",'aria-label="Chụp ảnh mẫu"')}${button("Dùng ảnh","use-photos","","plain",n>=3?"":"disabled")}</div>
    ${thumbs(d,phase)}${hint("Mô phỏng 3 góc xem từ một ảnh · Cách điểm gốc 18 m.")}`;
}
function syncPage() {
  return panel(online?"Đang có mạng":"Đang ngoại tuyến",hint("Mô phỏng trên máy · Dữ liệu được xóa khi tải lại trang.")+
    line("Chờ đồng bộ",queue.length+" mục")+button(online?"Thử mất mạng":"Bật kết nối mẫu","toggle-network","","plain")+
    (queue.length ? button(syncFailed?"Bỏ mô phỏng lỗi":"Mô phỏng lỗi đồng bộ","sync-error","","plain") : "")+
    (syncFailed?hint("Gửi lỗi · Hồ sơ vẫn còn trong hàng đợi mẫu."):""))+
    panel("Trên thiết bị",item("sync","Hàng đợi",queue.length+" mục","queue-info","all")+
      item("file","Bản nháp","Tiếp tục thao tác đang dở","drafts","")+
      item("list","Chính sách","Xem quy tắc đã tải khi nhận việc","policy",""));
}
function queueInfo(ref) {
  const rows=ref==="all"?queue:queue.filter(d=>d.ref===ref);
  openSheet("Hàng đợi",hint(online?"Bản mẫu dừng ở bước lưu cục bộ.":"Chờ kết nối · Chưa gửi lên máy chủ.")+
    (rows.map(d=>line(taskBy(d.id).code, d.summary || `${types[d.type]} · ${d.before+d.after} ảnh`)).join("") || hint("Chưa có hồ sơ trong hàng đợi.")));
}
function profile() {
  return panel("",`<div class="feature"><img src="../../../assets/logo_hoanghai_icon.png" alt="Hoàng Hải"><div><strong>Nguyễn Văn Minh</strong>${hint("Đội sửa chữa · CREW-017")}</div></div>`+
    line("Đã hoàn thành",buildDemoTasks(today).filter(t=>t.status==="completed").length+" việc"))+
    panel("Tùy chọn",item("moon","Giao diện","Chuyển giữa sáng và tối","appearance","")+
      item("sync","Đồng bộ",queue.length+" mục đang chờ","nav","sync")+
      item("grid","Màn hình Crew","18 mục minh họa","screen-picker","")+
      item("flask","Dữ liệu mẫu","Đổi tình huống danh sách","scenarios",""));
}
function workspace(screen,id) {
  const d=currentDraft();
  if (d?.done || (id && taskBy(id).status==="queued" && screen!=="task-map")) {
    return panel("Đã lưu vào hàng đợi",hint("Hồ sơ mẫu đã khóa.")+primary("Xem đồng bộ","nav","sync"));
  }
  switch(screen) {
    case "sync": return syncPage();
    case "profile": return profile();
    case "task-map": return mapScreen(taskBy(id));
    case "field-discovery": return survey(taskBy(id));
    case "progress": return progress(taskBy(id));
    case "report-defect":
    case "field-review": return measure(d);
    case "viewfinder": return camera(d,state.current.phase);
    case "complete": return completion(d);
    default: return "";
  }
}
function openCamera(d,phase,quick=false) {
  show({screen:"viewfinder",id:d.id,ref:d.ref,phase,quick});
}
function unfinishedDiscovery(id) {
  if (!drafts.get(newRef(id))?.touched) return false;
  openSheet("Còn lỗi đang ghi",hint("Hoàn tất bản nháp hoặc bỏ bản ghi nhầm trước khi kết thúc nhiệm vụ.")+
    primary("Tiếp tục ghi lỗi","discover",id)+button("Bỏ bản nháp","discard",id,"plain"));
  return true;
}
function enqueue(d) {
  if (d.done) return;
  if (d.index==="main" && unfinishedDiscovery(d.id)) return;
  d.done=true;
  queue.push(d);
  record(d.id,`${types[d.type]} · ${d.before+d.after} ảnh mẫu`);
  const id=d.id, mode=taskBy(id).mode;
  let next={screen:"progress",id};
  if (d.index==="new" && mode==="survey") next={screen:"field-discovery",id};
  if (d.index==="new" && mode==="measure") {
    const mainDraft=draftFor(id);
    next={screen:mainDraft.repair?"complete":"field-review",id,ref:mainDraft.ref};
  }
  if (d.index==="main") {
    changes.set(d.id,"queued");
    next={screen:"sync"};
  }
  leaveJobPages(next,"Đã lưu trong hàng đợi mẫu");
}
function finishJob(id,summary) {
  if (changes.get(id)==="queued" || unfinishedDiscovery(id)) return;
  changes.set(id,"queued");
  queue.push({id,ref:id,summary});
  record(id,summary);
  leaveJobPages({screen:"sync"});
}
function jump(route) {
  if (tabs.includes(route)) return selectTab(route);
  const first=draftFor("041");
  switch(route) {
    case "receiving": return receiving();
    case "wo-detail": return detail("041");
    case "notifications": return notices();
    case "navigation": return directions("041");
    case "repair-correction": return correction();
    case "execution-timeline": return timeline("041");
    case "sync-details": return queueInfo("all");
    case "field-review": return resume(first);
    case "report-defect": return resume(draftFor("041","new"));
    case "viewfinder": return first.done ? queueInfo(first.ref) : openCamera(first,"before",true);
    case "complete": return resume(draftFor("058","0"));
    case "field-discovery": {
      const id = "032";
      return show({screen:route,id});
    }
    default: show({screen:route,id:route==="progress"?"058":"041"});
  }
}

Object.assign(actions,{
  "screen-picker": picker, receiving, notices, photo:photoMenu,
  jump:b=>jump(b.dataset.value),
  nav:b=>selectTab(b.dataset.value),
  "sync-error"() { syncFailed=!syncFailed; renderContents(); },
  continue() {
    const rows=continuations();
    if (rows.length!==1) return actions.drafts();
    const row=rows[0];
    actions[row.action]({dataset:{value:row.value}});
  },
  back:()=>history.back(),
  "all-tasks"() { state.filters.group="active";resetFilters();show({screen:"tasks"}); },
  detail:b=>detail(keyOf(taskBy(b.dataset.value))),
  notice(b) {read.add(b.dataset.value);detail(b.dataset.value);},
  "mark-read"() {["044","038","042"].forEach(id=>read.add(id));notices();},
  "toggle-network"(b) {
    online=!online;
    renderContents();
    if(b.dataset.value==="receiving") receiving();
    else toast(online?"Mô phỏng có mạng":"Mô phỏng mất mạng");
  },
  accept(b) {
    const id=b.dataset.value;
    if (!online || taskBy(id).status!=="new") return;
    changes.set(id,"accepted");
    renderContents();
    detail(id);
  },
  decline(b) {
    if (b.dataset.value==="046") return;
    openSheet("Từ chối nhiệm vụ",hint(taskBy(b.dataset.value).code)+
      '<label>Lý do<select id="reason"><option>Trùng lịch làm việc</option><option>Không đủ thiết bị</option></select></label>'+
      primary("Xác nhận từ chối","reject",b.dataset.value));
  },
  reject(b) {
    const id=b.dataset.value;
    if (!online || id==="046" || taskBy(id).status!=="new") return;
    changes.set(id,"rejected");
    record(id,byId("reason").value);
    renderContents();
    receiving();
  },
  work:b=>start(b.dataset.value),
  package:b=>show({screen:"progress",id:b.dataset.value}),
  map:b=>show({screen:"task-map",id:b.dataset.value}),
  directions:b=>directions(b.dataset.value),
  timeline:b=>timeline(b.dataset.value),
  discover:b=>resume(draftFor(b.dataset.value,"new")),
  discard(b) {
    const id=b.dataset.value, d=drafts.get(newRef(id));
    if (!d || d.done) return;
    openSheet("Bỏ bản nháp này?",hint(taskBy(id).code+" · "+types[d.type]+" · "+(d.before+d.after)+" ảnh. Các lỗi đã lưu vẫn được giữ.")+
      primary("Giữ lại","close-sheet")+button("Xác nhận bỏ bản nháp","confirm-discard",id,"plain"));
  },
  "confirm-discard"(b) {
    const id=b.dataset.value;
    drafts.delete(newRef(id));
    renderContents();
    dismiss();
    toast("Đã bỏ bản nháp lỗi mới");
  },
  repair:b=>resume(drafts.get(b.dataset.value)),
  "photo-job"(b) {
    const id=b.dataset.value;
    if (taskBy(id).mode==="normal") return start(id);
    const d=draftFor(id,taskBy(id).mode==="survey"?"new":"main");
    openCamera(d,d.repair && d.before>=3?"after":"before",true);
  },
  "inspect-photo"(b) {
    const [phase,index]=b.dataset.value.split("-");
    openSheet("Ảnh mẫu "+(Number(index)+1),`<img class="zoom" src="${photoSrc(currentDraft(),phase)}" alt="Toàn cảnh mặt đường">`+
      hint("Bản mẫu dùng các vùng khác nhau của cùng một ảnh để thử bố cục.")+primary("Đóng","close-sheet"));
  },
  camera:b=>openCamera(currentDraft(),b.dataset.value),
  capture() {
    const d=currentDraft();
    if(d.done) return;
    d[state.current.phase]++;
    d.touched=true;
    refreshForm();
    announce("Đã thêm ảnh mẫu thứ "+d[state.current.phase]);
  },
  "undo-photo"() {
    const d=currentDraft();
    if(!d.done && d[state.current.phase]>0) d[state.current.phase]--;
    refreshForm();
  },
  "use-photos"() {
    if (state.current.quick) {
      const d=currentDraft();
      const next={id:d.id,ref:d.ref,screen:d.repair?"complete":d.index==="new"?"report-defect":"field-review"};
      history.replaceState(next,"");
      return show(next,false);
    }
    history.back();
  },
  fast() {
    const d=currentDraft();
    if(!assessment(d).eligible || d.before<3) return;
    d.fast=true;
    d.repair=true;
    resume(d);
  },
  "save-measure"() {
    const d=currentDraft();
    if (assessment(d).valid && d.before>=3) enqueue(d);
  },
  finish() {
    const d=currentDraft();
    if(d.before>=3 && d.after>=3) enqueue(d);
  },
  "finish-package"(b) {
    const id=b.dataset.value;
    if (bundle(id).every((_,i)=>draftFor(id,String(i)).done)) finishJob(id,"Gói NORMAL · Đủ hồ sơ");
  },
  "end-survey"(b) {
    const id=b.dataset.value;
    if(unfinishedDiscovery(id)) return;
    openSheet("Kết thúc khảo sát",hint(`${taskBy(id).code} · ${queuedFor(id).length} lỗi. Sau khi kết thúc, bạn không thể thêm ảnh.`)+primary("Xác nhận kết thúc","confirm-end",id));
  },
  "confirm-end":b=>finishJob(b.dataset.value,"Đã kết thúc khảo sát"),
  "queue-info":b=>queueInfo(b.dataset.value),
  drafts() {
    openSheet("Việc đang dở",continuations().map(r=>item("file",taskBy(r.id).code,r.label,r.action,r.value)).join("")||hint("Chưa có việc đang dở."));
  },
  policy:()=>openSheet("Chính sách mẫu",hint("Áp dụng phiên bản đã giao theo nhiệm vụ. Xét từng lỗi độc lập.")+line("Loại lỗi","Ổ gà")+line("Dài × rộng × sâu tối đa","50 × 40 × 5 cm")+line("Thể tích tối đa","0,008 m³")+hint("Cần đạt cả bốn giới hạn và điều kiện kỹ thuật. Chỉ là ví dụ giao diện.")),
  appearance() {actions.theme();toast(document.documentElement.dataset.theme==="dark"?"Đã bật giao diện tối":"Đã bật giao diện sáng");}
});

function refreshForm() {
  const {screen,id}=state.current;
  disposeCrewMap();
  byId("workspace").innerHTML=workspace(screen,id);
  if (byId("crew-map")) mountCrewMap(taskBy(id));
  if (byId("volume-value")) updateMeasure(currentDraft());
}
byId("workspace").addEventListener("input",event=>{
  const d=currentDraft(), el=event.target;
  if (!d || d.done) return;
  if (el.dataset.size!==undefined) d.values[Number(el.dataset.size)]=el.value;
  else if(el.id==="note") d.note=el.value;
  else if(el.id==="defect-type") {d.type=Number(el.value); d.checked=false;byId("check").checked=false;}
  else if(el.id==="check") d.checked=el.checked;
  else return;
  d.touched=true;
  updateMeasure(d);
});

document.querySelector(".topbar").insertAdjacentHTML("afterbegin",button(icon("left"),"back","","icon-button",'id="go-back" aria-label="Quay lại" hidden'));
for(const el of document.querySelectorAll("[data-icon]")) el.insertAdjacentHTML("afterbegin",icon(el.dataset.icon));
applyTheme(document.documentElement.dataset.theme);
history.scrollRestoration="manual";
history.replaceState(state.current,"");
renderContents();

// Review links only open the three local examples. Back returns to the source.
const mapExample = new URLSearchParams(location.search).get("map");
if (["032","041","058"].includes(mapExample)) {
  history.replaceState(state.current,"",location.pathname);
  if (mapExample==="041") detail(mapExample);
  else start(mapExample);
  show({screen:"task-map",id:mapExample});
}
