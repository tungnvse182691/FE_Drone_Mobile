"use strict";

// Crew preview only. Never infer a server receipt from local records or connectivity.
Object.assign(iconPaths,{
  cloudUp:"M6 17a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 17h-1M12 21V10m-4 4 4-4 4 4",
  cloudDone:"M7 18H6a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 18h-1m-9-3 2.5 2.5 5-5",
  offline:"M2 2l20 20M3 8a16 16 0 0 1 2-1m4-2a16 16 0 0 1 12 3M6 12a10 10 0 0 1 3-1.5M15 10a9 9 0 0 1 3 2m-9 4a5 5 0 0 1 6 0m-3 4h.01",
  pencil:"m15 5 4 4M4 20l5-1L21 7l-4-4L5 15zM14 20h7",
  length:"M3 5v14M21 5v14M3 12h18m-4-4 4 4-4 4M7 8l-4 4 4 4",
  width:"M4 19 19 4M4 13v6h6m3-15h6v6M2 16l6 6m8-20 6 6",
  depth:"M4 4h16M4 20h16M12 4v16m-4-4 4 4 4-4M8 8l4-4 4 4",
  cube:"m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  saved:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  book:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4m-4 4h4m6-4h4m-4 4h4"
});
const policyGroups=["Ổ gà","Vết nứt","Lỗi khác"];
let policyTaskId;
function policyTasks() {
  return buildDemoTasks(today).filter(t=>!awaitingBundle.has(keyOf(t))&&["working","accepted","supplement","queued"].includes(t.status));
}
function policyTask() {
  const tasks=policyTasks();
  return tasks.find(t=>keyOf(t)===policyTaskId)||tasks.find(t=>t.status==="working")||tasks[0];
}
// Three road cross-sections for the lookup shortcuts. Colors follow the current theme.
function roadSample(i) {
  const marks=[
    '<path d="m27 23 4-5 8-1 6 3 1 4-8 4-8-1z" fill="var(--accent)" stroke="var(--accent-ink)"/><path d="m30 23 3-3 6-1 4 2-5 3-5 1Z" fill="var(--rail)"/>',
    '<path d="m20 26 12-2-1-3 10 1 2-4 11-2m-13 6 4 4 7 1" stroke="var(--accent-ink)" stroke-width="2.2"/>',
    '<path d="m23 22 12-6 13 6-12 6z" fill="var(--accent-surface)" stroke="var(--accent-ink)" stroke-dasharray="2 2"/><path d="m31 22 5-2m-1 4 6-3" stroke="var(--accent-ink)" stroke-width="1.6"/>'
  ];
  return `<svg class="road-sample" viewBox="0 0 72 48" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    <path d="M4 24 39 8l29 14v7L33 45 4 31Z" fill="var(--input)"/>
    <path d="M4 24 39 8l29 14-35 16Z" fill="var(--surface)" stroke="var(--input)"/>
    <path d="m11 24 29-13m-8 24 29-13" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="6 4"/>
    ${marks[i]}</svg>`;
}
function syncPage() {
  const pending=queue.length, rows=continuations(), task=policyTask();
  const photos=queue.reduce((n,r)=>n+(r.before||0)+(r.after||0),0);
  const failed=pending&&syncFailed;
  const tone=failed?"danger":!online?"warning":pending?"pending":"success";
  const title=failed?"Gửi chưa thành công":pending?pending+" mục chờ gửi":"Hàng đợi trống";
  const note=failed?"Các mục vẫn còn trên máy. Mở hàng đợi để kiểm tra.":
    !online?(pending?"Các mục sẽ chờ đến khi có mạng.":"Bạn vẫn có thể làm việc đã nhận."):
    pending?"Đã lưu trên máy, chưa gửi lên máy chủ.":"Chốt hồ sơ trong Công việc để đưa vào hàng đợi.";
  const entry=(symbol,name,sub,action,count)=>button(`<span class="glyph">${icon(symbol)}</span>
    <span class="grow"><b>${name}</b><small>${sub}</small></span>
    <span class="local-count">${count}</span>${icon("right")}`,action,action==="queue-info"?"all":"","item sync-entry");
  const shortcuts=policyGroups.map((name,i)=>button(roadSample(i)+name,"policy-group",String(i),"rule-shortcut")).join("");
  const heading=button(icon("book")+"<strong>Chính sách Fast Track</strong>"+icon("right"),"policy","","policy-open");
  return `<section class="panel sync-overview">
    <div class="sync-intro" data-tone="${tone}" role="status">
      <span class="sync-emblem">${icon(failed?"alert":!online?"offline":pending?"cloudUp":"cloudDone")}</span>
      <div><span class="badge" data-tone="${online?"success":"warning"}">${icon(online?"wifi":"offline")}${online?"Có mạng":"Ngoại tuyến"}</span>
        <h2>${title}</h2></div>
    </div>
    <p class="hint">${note}</p>
    ${entry("inbox","Hàng đợi",pending?photos+" ảnh · "+new Set(queue.map(d=>d.id)).size+" nhiệm vụ":"Hồ sơ và ảnh đã chốt","queue-info",pending)}
    ${entry("pencil","Việc đang dở",rows.length?taskBy(rows[0].id).code+" · "+rows[0].label:"Bản nháp và chuyến chưa xong","drafts",rows.length)}
  </section>
  ${task?`<section class="panel policy-preview">${heading}
    <div class="policy-context"><b class="mono">${task.code}</b><span>·</span>${task.location}</div>
    <div class="rule-shortcuts">${shortcuts}</div>
    <small class="offline-note">${icon("saved")}Có thể tra cứu khi mất mạng</small>
  </section>`:panel("Chính sách Fast Track",hint("Nhận nhiệm vụ để tải chính sách của dự án."))}
  <div class="sync-tools">${button(icon("flask")+"Thử trạng thái đồng bộ","sync-demo","","plain")}
    ${hint("Bản mẫu lưu tạm trên máy đến khi tải lại trang.")}</div>`;
}
function showSyncDemo() {
  openSheet("Thử trạng thái",hint("Chỉ thay đổi bản mẫu trên máy. Không gửi hồ sơ thật.")+
    item(online?"offline":"wifi",online?"Thử mất mạng":"Bật lại kết nối",online?"Đang có mạng":"Đang ngoại tuyến","toggle-network","sync-demo")+
    (queue.length?item(syncFailed?"refresh":"alert",syncFailed?"Bỏ mô phỏng lỗi":"Mô phỏng lỗi gửi","Giữ toàn bộ hồ sơ trong hàng đợi","sync-error","demo"):hint("Chốt một hồ sơ để thử lỗi gửi.")));
}
function policyHeader(t) {
  const expired=t.due!=null&&t.due<=Date.now();
  return `<div class="policy-meta"><span class="badge" data-tone="neutral">Bản mẫu · V1</span>
    <span>${icon("clock")}${t.status==="queued"?"Hồ sơ đã chốt":expired?"Đã quá hạn bắt đầu":t.due?"Hạn "+timeFormat.format(t.due)+" · "+shortDate(vietnamDay(t.due)):"Chưa có hạn"}</span></div>`;
}
function policyRules(group) {
  if(group===2) return `<div class="other-rules">${[3,4,5].map(i=>`<div>${icon(i===5?"file":"tool")}<span><strong>${types[i]}</strong><small>${i===5?"Ghi nhận để theo dõi":"Chuyển PM xem xét sửa theo kế hoạch"}</small></span></div>`).join("")}</div>`+
    hint("Ba loại này không áp dụng sửa nhanh trong chính sách mẫu.");
  const crack=group===1;
  const [length,width,depth]=fastLimits.dimensionsMm.map(v=>"≤ "+v/10+" cm");
  const limits=crack?[["length","Độ mở lớn nhất","< "+fastLimits.openingMm+" mm"]]:
    [["length","Chiều dài",length],["width","Chiều rộng",width],["depth","Độ sâu",depth],["cube","Thể tích","≤ "+volumeLimit()]];
  const checks=Object.values(crack?crackCriteria:potholeCriteria);
  return `<div class="policy-limits${crack?" single":""}">${limits.map(([symbol,label,value])=>`<div>${icon(symbol)}<span><small>${label}</small><b>${escapeText(value)}</b></span></div>`).join("")}</div>
    ${hint(crack?"Chỉ áp dụng cho nứt dọc và nứt ngang. Nứt xiên và nứt da cá sấu cần PM xem xét.":"Cần đạt cả 4 giới hạn. Thể tích tự tính từ dài × rộng × sâu.")}
    <h3>Điều kiện thi công</h3>
    <ul class="policy-checks">${checks.map(label=>`<li>${label}</li>`).join("")}</ul>
    <div class="policy-evidence">${icon("camera")}<div><b>3–5 ảnh trước · 3–5 ảnh sau</b>
    <small>Từng ảnh trước cần GPS sai số ≤ 60 m. Ảnh sau chỉ ghi thời gian.</small></div></div>`;
}
function openPolicy(group=0,id) {
  if(id) policyTaskId=id;
  const t=policyTask();
  if(!t) return;
  policyTaskId=keyOf(t);
  const options=policyTasks().map(row=>`<option value="${keyOf(row)}" ${row.id===t.id?"selected":""}>${row.code} · ${row.location}</option>`).join("");
  const target=id?`<strong class="fixed-policy">${t.code} · ${t.location}</strong>`:
    `<select id="policy-task" aria-label="Chính sách theo nhiệm vụ"><button type="button"><selectedcontent></selectedcontent></button>${options}</select>`;
  openSheet("Chính sách Fast Track",`<div class="policy-sheet">
    ${target}
    <div id="policy-meta">${policyHeader(t)}</div>
    <div class="rule-tabs" role="group" aria-label="Nhóm lỗi">${policyGroups.map((label,i)=>button(label,"policy-tab",String(i),"rule-tab",`aria-pressed="${i===group}"`)).join("")}</div>
    <div id="policy-guide">${policyRules(group)}</div>
    ${hint("Áp dụng bản đã giao. Xét riêng từng lỗi.")}
  </div>`);
  byId("policy-task")?.addEventListener("change",event=>{
    policyTaskId=event.target.value;
    byId("policy-meta").innerHTML=policyHeader(policyTask());
    if(state.current.screen==="sync") {
      const opener=sheetOpener;
      refreshForm();
      sheetOpener=document.querySelector('.policy-preview [data-action="'+opener?.dataset.action+'"][data-value="'+opener?.dataset.value+'"]')||document.querySelector(".policy-open");
    }
  });
}
Object.assign(actions,{
  policy:()=>openPolicy(),
  "measure-policy"() {
    const d=currentDraft();
    openPolicy(isCrack(d)?1:d.type===0?0:2,d.id);
  },
  "policy-group":b=>openPolicy(Number(b.dataset.value)),
  "policy-tab"(b) {
    for(const tab of sheet.querySelectorAll(".rule-tab")) tab.setAttribute("aria-pressed",String(tab===b));
    byId("policy-guide").innerHTML=policyRules(Number(b.dataset.value));
  },
  "sync-demo":showSyncDemo
});
function emptySyncList(symbol,title,note) {
  return `<div class="sync-empty"><span class="glyph">${icon(symbol)}</span><h3>${title}</h3>${hint(note)}</div>`+
    button("Xem công việc","nav","tasks","secondary-button");
}
