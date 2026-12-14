"use strict";

// Local preview only. No browser permissions, transport, or application storage.
Object.assign(iconPaths, {
  pothole:"M3 10 7 6l5 1 4-2 5 5-2 6-6 3-8-3zM7 11l3 3 5-1 2-3",
  crosswise:"M3 5h18M3 19h18M2 12l5-2 4 3 4-3 3 2h4M11 13l-2 3",
  lengthwise:"M5 3v18M19 3v18M11 2l2 6-3 4 3 4-2 6M10 12l-2-2",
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
const pending = () => dataView().items.filter(t=>t.status==="new");
function toast(text) {
  const el = byId("toast");
  clearTimeout(toastTimer);
  el.hidden = false;
  el.textContent = text;
  announce(text);
  toastTimer = setTimeout(()=>{el.hidden=true;}, 2600);
}

function renderSummary(items, more, now) {
  const active = items.filter(needsCrew);
  const metric = (label, action, count) => button(`<b>${icon(({today:"calendar",overdue:"clock",undated:"file"})[action])}${!listKnown(more) ? "–" : count}</b>${label}`,action,"","stat",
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
    rows.push({id:d.id, label:step+" · "+recordName(d), action:"repair", value:d.ref});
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
  bar.hidden = !tab || ["sync","profile"].includes(state.current.screen) || !rows.length;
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
  if (id && ["field-review","report-defect","field-discovery","progress","complete","viewfinder"].includes(screen)) policyTaskId=id;
  byId("page-title").textContent = screen==="field-review"&&isTarget(currentDraft())?"Xác minh hiện trường":screen === "home" ? "Chào "+crewProfile.displayName.split(" ").at(-1)+"!" : titles[screen];
  const date = (weekday(today)===6 ? "Chủ nhật" : weekdays[weekday(today)]) + ", " + shortDate(today);
  byId("subhead").textContent = (id ? taskBy(id).code : date) + " · " + (online ? "Bản mẫu" : "Mẫu ngoại tuyến");
  document.body.dataset.screen = screen;
  document.querySelector(".topbar [data-action=notices]").hidden = !tab;
  byId("go-back").hidden = tab;
  const activeTab = tab ? screen : "tasks";
  document.querySelector(".dock").hidden = ["viewfinder", "task-map"].includes(screen);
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
  // Forward navigation must not reopen an abandoned Fast Track session.
  if(old && next.screen==="viewfinder" && next.phase==="before" && (old.fast || old.after)) {
    show({screen:"complete",id:old.id,ref:old.ref},false);
    history.replaceState(state.current,"");
    return;
  }
  if (old && !old.repair && (next.screen==="complete" || (next.screen==="viewfinder" && next.phase==="after"))) {
    const review={screen:old.index==="new"?"report-defect":"field-review",id:old.id,ref:old.ref};
    show(review,false);
    history.replaceState(state.current,"");
    return;
  }
  if (old?.fast && ["field-review","report-defect"].includes(next.screen)) {
    show({screen:"complete",id:old.id,ref:old.ref},false);
    history.replaceState(state.current,"");
    return;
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
  const heading = taskHeader(t);
  let controls="";
  if (t.status==="new") {
    controls = hint(online ? "Nhận khi có mạng. Tải đủ dữ liệu để làm ngoại tuyến." : "Cần kết nối mạng để nhận nhiệm vụ.")+
      primary("Nhận nhiệm vụ","accept",id,!online)+(id==="046"?hint("Phân công thay thế · Chỉ nhận việc."):button("Từ chối","decline",id,"plain",online?"":"disabled"));
  } else if (awaitingBundle.has(id)) {
    controls=primary(icon("saved")+"Chuẩn bị ngoại tuyến","prepare-kit",id);
  } else if (editable) {
    const label = t.status==="supplement" ? "Xem yêu cầu sửa lại" : t.mode==="survey" ? "Mở chuyến khảo sát" : t.mode==="normal" ? "Xem gói sửa chữa" : t.mode==="field"?"Xác minh điểm 01":"Đo tại hiện trường";
    controls = primary(label,"work",id)+`<div class="pair">${button(icon("map")+" Bản đồ","map",id)}${button(icon("clock")+" Nhật ký","timeline",id)}</div>`;
  } else if (t.status==="queued") controls = primary("Xem hàng đợi","nav","sync");
  else if (t.status!=="rejected") controls = button("Xem nhật ký","timeline",id);
  openSheet(t.code,heading+taskFacts(t)+(editable?referenceButton(t,"detail"):"")+controls,restore);
}
function notices() {
  const notes = [["044","Phân công khảo sát"],["038","PM yêu cầu sửa lại"],["042","Hồ sơ đang chờ duyệt"]];
  openSheet("Thông báo",notes.map(([id,text])=>item(read.has(id)?"check":"bell",text,taskBy(id).code+" · "+statuses[taskBy(id).status].title,"notice",id)).join("")+
    button("Đánh dấu đã đọc tất cả","mark-read","","plain"));
}
function timeline(id) {
  const t=taskBy(id);
  const steps = ["PM giao nhiệm vụ"];
  if (!["new","rejected","cancelled"].includes(t.status)) steps.push(changes.has(id)?"Crew nhận việc":"Crew nhận việc và tải chính sách");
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
    drafts.set(ref,{id,ref,index,type,verificationTargetId:index==="main"&&taskBy(id).mode==="field"?"demo-point-01":null,preset:0,media:{before:[],after:[]},rejected:{before:[],after:[]},values:["","",""],note:"",checks:{},before:0,after:0,done:false,repair:taskBy(id).mode==="normal" && index!=="new"});
  }
  return drafts.get(ref);
}
function resume(d) {
  if(d.done) return show({screen:"sync"});
  const screen = d.repair ? "complete" : d.index==="new" ? "report-defect" : "field-review";
  show({screen, id:d.id, ref:d.ref});
}
function start(id) {
  if(awaitingBundle.has(id)) return prepareBundle(id);
  const t=taskBy(id);
  if (t.status==="supplement") return correction();
  if (t.mode==="survey") return show({screen:"field-discovery",id});
  if (t.mode==="normal") return show({screen:"progress",id});
  resume(draftFor(id));
}
const bundle = id => id==="038" ? ["Nứt ngang"] : ["Ổ gà","Nứt ngang","Nứt dọc"];
const queuedFor = id => queue.filter(d=>d.id===id);
function survey(t) {
  const id=keyOf(t), rows=queuedFor(id);
  return panel("Tuyến được giao",routePreview(t)+line("Lỗi đã ghi nhận",rows.length)+
    hint("Đi hết tuyến bảo hành. Có thể kết thúc khi không phát hiện lỗi."))+
    panel("Ghi nhận hiện trường",(rows.map(d=>recordRow(d,"survey")).join("")||hint("Chưa ghi nhận lỗi nào."))+
      button(icon("plus")+" Ghi lỗi mới","discover",id,"dashed"))+
    primary("Kết thúc chuyến","end-survey",id);
}
// The queue is local. A photo set alone never completes a repair.
function repairRow(d,i,correction) {
  const ready=validSet(d,"before")&&validSet(d,"after");
  const active=d.touched||d.before||d.after;
  const [status,tone]=d.done?["Đã ghi","success"]:ready?["Chờ xác nhận","info"]:
    active?["Đang làm","warning"]:correction?["Sửa lại","warning"]:["Chưa làm","neutral"];
  let step="Chụp 3–5 ảnh trước sửa";
  if(d.done) step=d.before+" ảnh trước · "+d.after+" ảnh sau";
  else if(ready) step="Đã đủ ảnh trước và sau";
  else if(d.before>=3) step="Ảnh sau sửa · "+d.after+"/5";
  else if(active) step="Ảnh trước sửa · "+d.before+"/5";
  const symbol=d.done?"check":ready?"file":"camera";
  const label=types[d.type];
  return button(`<span class="repair-symbol">${icon(["pothole","lengthwise","crosswise"][d.type]||"tool")}</span>
    <span class="repair-copy">
      <span class="row-meta"><strong>${i+1}. ${label}</strong><span class="badge" data-tone="${tone}">${status}</span></span>
      <span class="repair-step">${icon(symbol)}${step}</span>
    </span>${icon("right")}`,d.done?"queue-info":"repair",d.ref,"repair-row",`data-state="${tone}"`);
}
function progress(t) {
  const id=keyOf(t), correction=t.status==="supplement";
  const repairs=bundle(id).map((label,i)=>{
    const d=draftFor(id,String(i));
    d.type=types.indexOf(label);
    return d;
  });
  const count=repairs.filter(d=>d.done).length;
  const next=repairs.find(d=>!d.done&&d.touched)||repairs.find(d=>!d.done);
  const late=t.due!=null&&t.due<Date.now();
  const due=t.due==null?"Chưa có hạn":(late?"Quá hạn ":"Hạn ")+timeFormat.format(t.due)+" · "+shortDate(vietnamDay(t.due));
  const cta=next?button((next.touched?"Tiếp tục":"Bắt đầu")+" · Lỗi "+(Number(next.index)+1)+icon("right"),"continue-repair",next.ref,"primary"):
    primary(icon("sync")+"Đưa gói vào hàng đợi","finish-package",id);
  const route=`<section class="panel repair-overview">
    <button type="button" class="repair-map" data-action="map" data-value="${id}" aria-label="Xem vị trí lỗi trên bản đồ ${t.location}">
      <span id="repair-map" aria-hidden="true"></span>
      <span class="repair-place">${icon("pin")}${t.location}</span>
      <span class="repair-expand">${icon("enlarge")}Bản đồ</span>
    </button>
    <div class="repair-stats">
      <div class="row-meta"><strong>${count}/${repairs.length} lỗi đã sửa</strong>
        <span class="repair-due${late?" overdue":""}">${icon("clock")}${due}</span>
      </div>
      <progress aria-label="Số lỗi đã sửa trong gói" value="${count}" max="${repairs.length}"></progress>
    </div>
  </section>`;
  const reminder=correction&&next?`<div class="repair-note">${icon("alert")}PM yêu cầu sửa lại phần mép còn hở.</div>`:"";
  return route+reminder+
    `<div class="section-top repair-heading"><h2>Vị trí cần sửa</h2>${button(icon("plus")+"Báo lỗi mới","discover",id,"plain")}</div>
    <section class="panel repair-list" aria-label="Các lỗi trong gói">${repairs.map((d,i)=>repairRow(d,i,correction)).join("")}</section>
    <div class="repair-actions">${button(icon("clock")+"Nhật ký","timeline",id,"secondary-button")}${cta}</div>`+
    hint(next?"PM duyệt từng lỗi sau khi nhận đủ cả gói.":"Đã đủ hồ sơ. Đưa gói vào hàng đợi để đồng bộ.");
}

// B3 M05 sample revision only. No device signing, file upload or server decision.
const potholeCriteria={BASE_SOUND:"Nền ổn định",LOCALIZED:"Hư hỏng cục bộ",NO_JOINT_DAMAGE:"Không hỏng khe nối",SAFE:"Đủ điều kiện thi công an toàn",METHOD_READY:"Đã có phương án phù hợp"};
const crackCriteria={SINGLE:"Vết nứt đơn",NO_SPALL:"Không bong vỡ mép",NO_STEP:"Không chênh cao",STABLE:"Vết nứt ổn định",TREATMENT_NEEDED:"Cần xử lý",SAFE:"Đủ điều kiện thi công an toàn"};
const isCrack=d=>d.type===1||d.type===2;
const criteriaFor=d=>d.type===0?potholeCriteria:isCrack(d)?crackCriteria:{};
const fastLimits={dimensionsMm:[500,300,40],volumeM3:0.006,openingMm:3};
function formatVolumeM3(mm) {
  const prod=mm.reduce((a,b)=>a*BigInt(b),1n);
  const whole=prod/1000000000n;
  const frac=(prod%1000000000n).toString().padStart(9,"0");
  return whole+"."+frac;
}
const volumeLimit=()=>fastLimits.volumeM3.toFixed(9)+" m³";
const lastShot=photos=>Math.max(...photos.map(p=>p.time));
function validSet(d,phase) {
  const photos=d.media[phase];
  return photos.length>=3 && photos.length<=5 && photos.length===d[phase] &&
    new Set(photos.map(p=>p.id)).size===photos.length &&
    photos.every(p=>phase==="after" && d.fast ? !p.gps && p.time>=d.performedAt :
      !p.gps?.blocked && p.gps?.accuracy>=0 && p.gps.accuracy<=60);
}
function assessment(d) {
  const crack=isCrack(d), data=d.values.slice(0,crack?2:3);
  const numbers=data.map(v=>Number(v.trim().replace(",",".")));
  const valid=data.every(v=>(crack?/^\d+(?:[.,]\d{1,3})?$/:/^\d+(?:[.,]\d)?$/).test(v.trim())) &&
    numbers.every(n=>Number.isFinite(n)&&n>0&&n<=10000);
  const mm=numbers.map(v=>Math.round(v*10));
  const volume=crack?null:mm.reduce((a,b)=>a*b,1)/1e9;
  const volumeText=crack||!valid?null:formatVolumeM3(mm);
  const limits=fastLimits.dimensionsMm, over=mm.findIndex((v,i)=>v>limits[i]);
  const keys=Object.keys(criteriaFor(d));
  // In this fixture the section warranty and pinned revision cover the full task.
  const deadline=taskBy(d.id).due;
  const start=d.before>=3?lastShot(d.media.before):Date.now();
  const reason=!valid?(crack?"Nhập chiều dài và độ mở dương.":"Nhập đủ ba số đo dương, tối đa 1 chữ số thập phân theo cm."):
    !keys.length?"Loại lỗi này không áp dụng sửa nhanh.":
    deadline!=null && start>=deadline?"Đã hết hạn bắt đầu sửa nhanh.":
    crack?(numbers[1]>=fastLimits.openingMm?"Độ mở phải nhỏ hơn "+fastLimits.openingMm+" mm.":""):
    over!==-1?["Chiều dài","Chiều rộng","Độ sâu"][over]+" vượt giới hạn "+limits[over]/10+" cm.":
    volume>fastLimits.volumeM3?"Thể tích vượt giới hạn "+volumeLimit()+".":"";
  return {valid,eligible:!reason&&keys.every(k=>d.checks[k]),volume,volumeText,reason};
}
function updateMeasure(d) {
  const {valid,eligible,volumeText,reason}=assessment(d);
  const result=byId("result");
  if(reason) d.checks={};
  const checks=document.querySelectorAll("[data-criterion]");
  for(const check of checks) {
    check.disabled=Boolean(reason);
    check.checked=Boolean(d.checks[check.dataset.criterion]);
  }
  if(checks.length) {
    byId("checked-count").textContent=Object.values(d.checks).filter(Boolean).length+"/"+checks.length;
    if(reason) byId("technical").open=false;
  }
  if(byId("volume-value")) byId("volume-value").textContent=valid && volumeText ? volumeText+" m³" : "—";
  result.dataset.tone=reason&&valid?"warning":eligible?"success":"neutral";
  result.textContent=reason ? reason+(valid?(isTarget(d)?" Gửi kết luận để PM xem xét.":" Lưu kết quả đo để PM xem xét."):"") :
    !eligible?"Số đo đạt. Kiểm tra đủ các điều kiện thi công.":
    d.before<3?"Cần đủ 3 ảnh trước sửa để bắt đầu.":"Đủ điều kiện bắt đầu sửa nhanh.";
  byId("before-title").textContent=eligible?"Trước sửa":"Ảnh hiện trường";
  byId("before-hint").textContent=eligible?"Dùng bộ ảnh vừa đo làm ảnh trước sửa. Sau khi sửa, chụp thêm 3–5 ảnh.":"Chụp 3–5 ảnh khi đo tại hiện trường.";
  byId("fast").hidden=!eligible;
  byId("fast").disabled=!eligible||!validSet(d,"before");
  byId("save-measure").disabled=(!isTarget(d)&&!valid)||!validSet(d,"before");
}
function evidence(d, phase, title) {
  const n=d[phase];
  return `<div class="proof"><div class="section-top"><h3>${title}</h3><b>${n}/5 ảnh</b></div>
    ${n ? thumbs(d,phase) : ""}
    ${button(icon("camera")+(n===5?" Xem và thay ảnh":n?" Chụp thêm":" Chụp tại hiện trường"),"camera",phase,"dashed")}</div>`;
}
function measure(d) {
  const fresh=d.index==="new", target=isTarget(d);
  const intro=target?verificationPanel(d):"";
  if(target&&!(d.outcome==="CONFIRMED"&&d.evaluateFast)) return intro+
    (d.outcome==="CONFIRMED"?button(icon("ruler")+"Đo để xét sửa nhanh","evaluate-fast",d.ref,"secondary-button"):"")+
    (d.outcome?panel("",`<label>Ghi chú tại điểm<input id="note" maxlength="160" value="${escapeText(d.note)}" placeholder="Mô tả hiện trường nếu cần"></label>`+evidence(d,"before","Ảnh xác minh")+hint("Chụp 3–5 ảnh tại điểm được giao."))+
      primary("Lưu kết quả xác minh","save-verification",d.ref,!validSet(d,"before")):"")+
    button(icon("plus")+" Báo lỗi mới","discover",d.id,"plain");
  const crack=isCrack(d);
  const labels=crack?["Dài (m)","Độ mở lớn nhất (mm)"]:["Dài (cm)","Rộng (cm)","Sâu (cm)"];
  const fields=labels.map((label,i)=>`<label>${label}<input data-size="${i}" inputmode="decimal" maxlength="10" placeholder="0" value="${escapeText(d.values[i])}"></label>`).join("");
  const checks=Object.entries(criteriaFor(d)).map(([key,label],i)=>`<label class="check"><input ${i?"":'id="check"'} type="checkbox" data-criterion="${key}" disabled aria-describedby="result">${label}</label>`).join("");
  const type=fresh||target ? `<label>Loại lỗi<select id="defect-type">${types.map((v,i)=>`<option value="${i}" ${i===d.type?"selected":""}>${v}</option>`).join("")}</select></label>
    <label>Ghi chú<input id="note" maxlength="160" value="${escapeText(d.note)}" placeholder="Vị trí, dấu hiệu nhận biết"></label>` :
    taskHeader(taskBy(d.id))+referenceButton(taskBy(d.id),"form");
  return intro+panel("", type+`<div class="sizes${crack?" crack-sizes":""}">${fields}</div>`+
    (crack?"":line("Thể tích tự tính",'<output id="volume-value">—</output>'))+
    button(icon("book")+"Chính sách Fast Track"+icon("right"),"measure-policy",d.ref,"policy-open")+
    (checks?`<details id="technical"><summary>Điều kiện thi công <span id="checked-count"></span></summary>${checks}</details>`:"")+`
    <p id="result" class="hint" aria-live="polite"></p>`)+
    panel("",evidence(d,"before",'<span id="before-title">Ảnh hiện trường</span>')+'<p class="hint" id="before-hint"></p>')+
    `<button class="primary" id="fast" data-action="fast" hidden>Bắt đầu sửa nhanh</button>
    <button class="secondary-button" id="save-measure" data-action="save-measure">${target?"Chỉ gửi kết luận và ảnh":"Lưu kết quả đo"}</button>`+
    (target?hint("Số đo chỉ dùng để xét sửa nhanh. Kết quả xác minh thường chỉ gửi kết luận, ghi chú và ảnh."):"")+
    (!fresh?button(icon("plus")+" Báo lỗi mới","discover",d.id,"plain"):"");
}
function completion(d) {
  const ready=validSet(d,"before") && validSet(d,"after");
  return panel(types[d.type],stepSummary(d)+(d.fast?hint("Fast Track · Đã lưu ảnh trước sửa từ lần đo này."):
    button(icon("tool")+"Phương án được giao"+icon("right"),"method",d.ref,"policy-open"))+
    (d.fast || d.after ? "<h3>Trước sửa · "+d.before+" ảnh</h3>"+thumbs(d,"before") : evidence(d,"before","Trước sửa"))+
    (d.before>=3 ? evidence(d,"after","Sau sửa") : hint("Chụp đủ 3 ảnh trước khi sửa."))+
    proofSummary(d))+
    hint("Cần 3–5 ảnh trước và 3–5 ảnh sau. Không thể thay ảnh sau khi xác nhận.")+
    primary("Xác nhận hoàn thành","finish",d.ref,!ready);
}
function photoSrc(d,phase) {
  return phase==="after"?"repair.jpg":d.type===0?"road.jpg":"crack.jpg";
}
function queueInfo(ref) {
  const rows=ref==="all"?queue:queue.filter(d=>d.ref===ref);
  if(!rows.length) return openSheet("Hàng đợi",emptySyncList("inbox","Hàng đợi trống","Khi bạn chốt hồ sơ, ảnh và kết quả sẽ xuất hiện tại đây."));
  const title=syncFailed?"Chưa gửi được":online?"Đang chờ gửi":"Đang chờ mạng";
  openSheet("Hàng đợi",`<div class="queue-note">${icon(syncFailed?"alert":online?"cloudUp":"offline")}<div><b>${title} · ${rows.length} mục</b>${hint("Hồ sơ đã lưu trên máy. Bản mẫu không gửi dữ liệu thật.")}</div></div>`+
    rows.map(d=>d.summary?line(taskBy(d.id).code,d.summary):recordRow(d,"queue",ref)).join("")+
    [...new Set(rows.map(d=>d.id))].map(id=>button(icon("flask")+"Thử đồng bộ · "+taskBy(id).code,"receipt",id,"plain")).join(""));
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
  if(!validSet(d,"before") || (d.repair && !validSet(d,"after"))) return;
  if(d.fast && (!d.repair || !assessment(d).eligible)) return;
  if(isTarget(d)&&!d.fast) { d.values=["","",""]; d.evaluateFast=false; }
  d.done=true;
  d.savedAt=Date.now();
  if(d.fast) d.finishedAt=lastShot(d.media.after);
  const extras=queuedFor(d.id).filter(row=>row.index==="new").length;
  const reserved=taskBy(d.id).mode==="normal"?bundle(d.id).length:["measure","field"].includes(taskBy(d.id).mode)?1:0;
  d.number=d.index==="new"?reserved+extras+1:d.index==="main"?1:Number(d.index)+1;
  // Only accepted captures travel with the queued record. Rejected shots stay on this device.
  const {rejected,...accepted}=d;
  queue.push(accepted);
  record(d.id,`${recordName(d)} · ${d.before+d.after} ảnh mẫu`);
  const id=d.id, mode=taskBy(id).mode;
  let next={screen:"progress",id};
  if (d.index==="new" && mode==="survey") next={screen:"field-discovery",id};
  if (d.index==="new" && ["measure","field"].includes(mode)) {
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
    case "viewfinder": return first.done ? queueInfo(first.ref) : openCamera(first,first.repair?"after":"before",true);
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
  "sync-error"() { syncFailed=!syncFailed; renderContents(); dismiss(); },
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
    else if(b.dataset.value==="sync-demo") dismiss();
    else toast(online?"Mô phỏng có mạng":"Mô phỏng mất mạng");
  },
  accept(b) {
    const id=b.dataset.value;
    if (!online || taskBy(id).status!=="new") return;
    changes.set(id,"accepted");
    awaitingBundle.add(id);
    renderContents();
    prepareBundle(id);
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
  "continue-repair":b=>actions.repair(b),
  "photo-job"(b) {
    const id=b.dataset.value;
    if (awaitingBundle.has(id)||["normal","field"].includes(taskBy(id).mode)) return start(id);
    if(taskBy(id).mode==="survey") return resume(draftFor(id,"new"));
    const d=draftFor(id);
    openCamera(d,d.repair && d.before>=3?"after":"before",true);
  },
  "inspect-photo":b=>photoDetail(currentDraft(),b.dataset.value),
  camera:b=>openCamera(currentDraft(),b.dataset.value),
  capture:takeSample,
  "undo-photo"() {
    const d=currentDraft(),phase=state.current.phase;
    if(d.done || !d[phase] || (phase==="before"&&(d.fast||d.after))) return;
    delete state.current.retake;
    d.media[phase].pop();
    d[phase]=d.media[phase].length;
    refreshCapture(d,phase);
    announce("Còn "+d[phase]+" ảnh đạt.");
    if (sheet.open) photoTray();
  },
  "use-photos"() {
    if (state.current.retake!=null || !validSet(currentDraft(),state.current.phase)) return;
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
    if(!assessment(d).eligible || !validSet(d,"before")) return;
    d.performedAt=lastShot(d.media.before);
    d.fast=true;
    d.repair=true;
    // Starting fixes the before set. Back returns to the job, not to editable measurements.
    const next={...state.current,screen:"complete",top:0};
    history.replaceState(next,"");
    show(next,false);
  },
  "save-verification"() {
    const d=currentDraft();
    if (isTarget(d)&&outcomes[d.outcome]&&validSet(d,"before")) enqueue(d);
  },
  "save-measure"() {
    const d=currentDraft();
    if (!d.repair && (isTarget(d)||assessment(d).valid) && validSet(d,"before")) enqueue(d);
  },
  finish() {
    const d=currentDraft();
    if(d.repair && d.before>=3 && d.after>=3) enqueue(d);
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
    openSheet("Việc đang dở",continuations().map(r=>item("file",taskBy(r.id).code,r.label,r.action,r.value)).join("")||emptySyncList("pencil","Không có việc đang dở","Bạn có thể mở nhiệm vụ đã nhận từ mục Công việc."));
  },
  appearance() {actions.theme();toast(document.documentElement.dataset.theme==="dark"?"Đã bật giao diện tối":"Đã bật giao diện sáng");}
});

function refreshForm() {
  const {screen,id}=state.current;
  disposeCrewMap();
  byId("workspace").innerHTML=workspace(screen,id);
  if (byId("crew-map")) mountCrewMap(taskBy(id));
  if (byId("repair-map")) mountRepairMap(taskBy(id));
  if (byId("locator")) mountLocator(currentDraft());
  if (byId("result")) updateMeasure(currentDraft());
}
byId("workspace").addEventListener("input",event=>{
  const d=currentDraft(), el=event.target;
  if (!d || d.done) return;
  if (el.dataset.size!==undefined) d.values[Number(el.dataset.size)]=el.value;
  else if(el.id==="note") d.note=el.value;
  else if(el.id==="defect-type") {
    d.type=Number(el.value);
    d.checks={};
    d.values=["","",""];
    d.touched=true;
    refreshForm();
    byId("defect-type").focus({preventScroll:true});
    return;
  }
  else if(el.dataset.criterion) d.checks[el.dataset.criterion]=el.checked;
  else return;
  d.touched=true;
  if (byId("result")) updateMeasure(d);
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
