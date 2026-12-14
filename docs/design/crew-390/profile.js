"use strict";

// Session-only fixtures shaped like GET /profile and GET /me/phone-number.
// Avatar data belongs to this preview only, never to a profile update or evidence queue.
const crewProfile = {
  userId:"00000000-0000-4000-8000-000000000017", username:"crew.017",
  displayName:"Nguyễn Văn Minh", email:"minh.crew@example.com",
  roleCode:"REPAIR_CREW", status:"ACTIVE", phoneNumber:null, phoneNumberConfirmed:false
};
let previewPortrait = "", portraitSource;
Object.assign(iconPaths,{
  mail:"M3 5h18v14H3zM3 6l9 7 9-7",
  phone:"M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-4l-5-2-2 2a15 15 0 0 1-6-6l2-2-2-5z",
  portrait:"M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"
});

// Decorative scene only. Curved road and landmarks don't represent task geometry.
function profileLandscape() {
  return `<svg class="profile-cover" viewBox="0 0 360 106" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="crew-sky" x2="0" y2="1"><stop stop-color="var(--sky)"/><stop offset="1" stop-color="var(--horizon)"/></linearGradient>
      <g id="crew-tree"><path d="M-1 0v-9h2v9" fill="var(--pines)"/><path d="M0-26-5-15h2l-5 9H8l-5-9h2Z" fill="var(--pines)"/></g>
      <g id="verge-post"><path d="M0 0v-9h3v9" fill="#fff4dc"/><path d="M0-7h3v3H0z" fill="#e35c1c"/></g>
    </defs>
    <path fill="url(#crew-sky)" d="M0 0h360v106H0z"/>
    <circle class="day-sky" cx="238" cy="35" r="21" fill="var(--sun)"/>
    <path class="night-sky" fill="var(--sun)" d="M239 14a21 21 0 1 0 19 30 22 22 0 0 1-19-30Z"/>
    <path class="night-sky" stroke="#ffebcb" stroke-linecap="round" stroke-width="1.7" d="M38 23h.1M93 36h.1M158 14h.1M192 29h.1M278 20h.1M322 10h.1"/>
    <path d="M26 34h82m-51-6h23m203-8h36m-189 23h67m-50-5h17" fill="none" stroke="var(--sun)" stroke-opacity=".65" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M0 40 31 24l34 22 27-8 28 13 25-8 44 16 23-11 26 10 48-29 24 8 29-17 21 14v72H0Z" fill="var(--distant)"/>
    <path d="m0 33 34 9 63 24 29-12 23 4 16-6 38 12 25-3 39-9 35-9 36-12 22 3v72H0Z" fill="var(--ridge)"/>
    <path d="M0 52q44-11 105 4t124 10q55-13 131-17v57H0Z" fill="var(--field)"/>
    <path d="M0 44q43 4 86 21t106 13l58-6q46-7 110-15v49H0Z" fill="var(--slope)"/>
    <path d="M0 68q75-9 132 12l55 8 85-2 88-16v36H0Z" fill="var(--bank)"/>
    <path d="M164 106q9-21 75-29c33-4 30-10-9-12 57 0 60 10 21 16q-26 6 23 25Z" fill="var(--asphalt)" stroke="var(--sun)" stroke-width="1.6"/>
    <path d="M217 106c-24-18 18-23 38-28 24-6 15-10-11-12" fill="none" stroke="#fff2cd" stroke-width="1.65" stroke-dasharray="11 6 6 5 4 3 3 3"/>
    <g><use href="#crew-tree" transform="translate(13 79) scale(1.8)"/><use href="#crew-tree" transform="translate(32 76) scale(1.3)"/>
    <use href="#crew-tree" transform="translate(108 73) scale(.75)"/><use href="#crew-tree" transform="translate(120 76) scale(1.1)"/>
    <use href="#crew-tree" transform="translate(134 77) scale(.6)"/><use href="#crew-tree" transform="translate(303 70) scale(.75)"/>
    <use href="#crew-tree" transform="translate(322 76) scale(1.25)"/><use href="#crew-tree" transform="translate(343 81) scale(2.05)"/><use href="#crew-tree" transform="translate(360 81) scale(1.5)"/></g>
    <use href="#verge-post" transform="translate(148 103) scale(1.6)"/><use href="#verge-post" transform="translate(178 88) scale(.92)"/>
    <use href="#verge-post" transform="translate(209 79) scale(.55)"/><use href="#verge-post" transform="translate(286 101) scale(1.4)"/>
    <use href="#verge-post" transform="translate(270 86) scale(.85)"/><use href="#verge-post" transform="translate(277 78) scale(.5)"/>
    <path d="M308 93V62" stroke="var(--pines)" stroke-width="3"/>
    <path d="m308 48 12 12-12 12-12-12z" fill="#ffac4d" stroke="var(--pines)" stroke-width="1.6"/>
    <path d="m310 56-4 4 4 4" fill="none" stroke="#352216" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M157 26q4-2 8 2 3-5 8-4m7-6q3-1 5 2 2-3 5-3" fill="none" stroke="var(--pines)" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`;
}
function defaultPortrait() {
  return `<svg class="crew-portrait" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="48" fill="#ffe0b9"/>
    <path d="M9 100q2-24 29-29h20q25 4 29 29" fill="#37383b"/>
    <path d="m37 71-11 5-9 23h23zm22 0 11 5 9 23H56" fill="#f47524"/>
    <path d="M31 75 28 97m37-22 3 22" stroke="#fff1b1" stroke-width="5"/>
    <path d="M39 60h18v14l-9 8-9-8" fill="#e89b62"/>
    <path d="m23 36 2 21 9 4h28l9-5 2-22Z" fill="#362620"/>
    <path d="M30 48q-10-6-7 5 1 6 8 6m35-11q10-6 7 5-1 6-8 6" fill="#e99c65"/>
    <path d="M28 38h40v13c0 12-11 21-20 21S28 63 28 51Z" fill="#ffbd80"/>
    <path fill="#38251f" d="M27 40h42v12l-5-5-2-6-26 1-9 10Z"/>
    <path d="M38 51v2m20-2v2" stroke="#38251f" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M43 61q5 4 10 0" stroke="#8b3d24" fill="none" stroke-linecap="round" stroke-width="2"/>
    <path d="M21 38q1-25 27-25t27 25" fill="#f57115"/>
    <path d="M26 35q1-17 16-19l-4 19Z" fill="#ffab39"/>
    <path d="m41 31-1-18q8-4 16 0l-1 18" fill="#ff9527" stroke="#e35810" stroke-width="1.6"/>
    <rect x="17" y="35" width="62" height="7" rx="3.5" fill="#e45c0d"/>
    <path d="M21 36h54" stroke="#ffad45" stroke-width="4" stroke-linecap="round"/>
    <path d="M44 24h8" stroke="#fff8df" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
}
function portraitContent() {
  if(previewPortrait) return '<img alt="Ảnh đại diện" src="'+previewPortrait+'">';
  return defaultPortrait();
}
const profileBuckets=[
  {title:"Chờ nhận",symbol:"inbox",states:["new"]},
  {title:"Cần làm",symbol:"tool",states:["working","accepted","supplement"]},
  {title:"Hoàn thành",symbol:"checkCircle",states:["completed"]}
];
iconPaths.checkCircle="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6";
function profileTasks(group,view=dataView()) {
  const {items,more}=view;
  if(more||["loading","error"].includes(state.scenario)) return null;
  return items.filter(t=>group.states.includes(t.status)).sort((a,b)=>(a.due??Infinity)-(b.due??Infinity));
}
function profile() {
  const u=crewProfile, dark=document.documentElement.dataset.theme==="dark";
  const view=dataView();
  const stats=profileBuckets.map((group,i)=>{
    const amount=profileTasks(group,view)?.length??"–";
    return button(`<span>${icon(group.symbol)}<b>${amount}</b></span>${group.title}`,"profile-tasks",String(i),"profile-stat");
  }).join("");
  const phone=u.phoneNumber?escapeText(u.phoneNumber):"Thêm số điện thoại";
  const verified=u.phoneNumberConfirmed?"Đã xác minh":"Chưa xác minh";
  return `<section class="panel profile-hero">
    ${profileLandscape()}
    <div class="profile-controls">
      ${button(portraitContent()+'<span>'+icon("camera")+'</span>',"portrait","","profile-avatar",'aria-label="Xem và chỉnh sửa ảnh đại diện"')}
      ${button(icon("pencil")+"Sửa hồ sơ","profile-edit","","edit-account")}
    </div>
    <div class="profile-name">
      <h2>${escapeText(u.displayName)}</h2>
      <div><span>${u.roleCode==="REPAIR_CREW"?"Đội sửa chữa":escapeText(u.roleCode)}</span>
      <span class="profile-status">${u.status==="ACTIVE"?"Đang hoạt động":escapeText(u.status)}</span></div>
    </div>
    <div class="profile-stats" role="group" aria-label="Nhiệm vụ của tôi">${stats}</div>
  </section>
  <section class="panel profile-info" aria-label="Thông tin cá nhân">
    <div class="contact-row"><span class="glyph">${icon("person")}</span><div><small>Tên đăng nhập</small><b>${escapeText(u.username)}</b></div></div>
    <div class="contact-row"><span class="glyph">${icon("mail")}</span><div><small>Email đăng nhập</small><b>${escapeText(u.email||"Chưa cập nhật")}</b></div></div>
    ${button(`<span class="glyph">${icon("phone")}</span><span class="grow"><small>${u.phoneNumber?"Điện thoại · "+verified:"Điện thoại"}</small><b>${phone}</b></span>${icon(u.phoneNumber?"right":"plus")}`,"profile-phone","","contact-row"+(u.phoneNumber?"":" missing-phone"))}
  </section>
  <section class="panel profile-settings" aria-label="Tùy chọn">
    ${button('<span class="glyph">'+icon("moon")+'</span><span class="grow"><b>Chế độ tối</b></span><span class="theme-switch"></span>',"appearance","","item",'id="profile-theme" role="switch" aria-checked="'+dark+'"')}
    ${button(`<span class="glyph">${icon("sync")}</span><span class="grow"><b>Đồng bộ</b></span><small>${queue.length?queue.length+" chờ gửi":"Hàng đợi trống"}</small>${icon("right")}`,"nav","sync","item")}
  </section>`;
}
function showProfileTasks(b) {
  const group=profileBuckets[Number(b.dataset.value)], rows=profileTasks(group);
  const title=group.title;
  if(!rows) return openSheet(title,hint("Chưa tải đủ danh sách để thống kê.")+button("Xem công việc","nav","tasks"));
  const empty=["Không có nhiệm vụ chờ nhận.","Bạn chưa có nhiệm vụ cần thực hiện.","Chưa có nhiệm vụ hoàn thành."];
  openSheet(title,rows.length?taskList(rows):hint(empty[Number(b.dataset.value)])+button("Xem công việc","nav","tasks"));
  const list=sheet.querySelector(".task-list");
  if(!list) return;
  const groupIndex=b.dataset.value;
  for(const row of list.querySelectorAll(".task-row")) {
    row.dataset.action="profile-detail";
    row.dataset.group=groupIndex;
  }
  if(b.dataset.task) {
    sheet.scrollTop=Number(b.dataset.scroll);
    list.querySelector('[data-value="'+b.dataset.task+'"]')?.focus({preventScroll:true});
  }
}

function saveProfilePreview(opener,message) {
  refreshForm();
  sheetOpener=document.querySelector('[data-action="'+opener+'"]');
  dismiss();
  toast(message);
}
function editProfile() {
  const u=crewProfile, opener=document.activeElement?.dataset.action==="profile-phone"?"profile-phone":"profile-edit";
  openSheet("Sửa hồ sơ",`<form id="edit-crew" novalidate>
    <div class="edit-identity"><div class="edit-portrait">${portraitContent()}</div><div><b>${escapeText(u.username)}</b><small>${escapeText(u.email||"Chưa cập nhật email")}</small></div></div>
    <label>Tên hiển thị<input name="displayName" required maxlength="200" autocomplete="off" value="${escapeText(u.displayName)}"></label>
    <label>Số điện thoại<input name="phoneNumber" type="tel" autocomplete="off" placeholder="Thêm số điện thoại" value="${escapeText(u.phoneNumber||"")}"></label>
    <small id="profile-warning" role="alert" hidden></small>
    <details class="account-readonly"><summary>Mã người dùng</summary><small>${u.userId}</small></details>
    ${hint(online?"Thay đổi chỉ giữ đến khi tải lại bản mẫu.":"Bạn đang ngoại tuyến. Kết nối mạng để sửa thông tin.")}
    <div class="pair">${button("Hủy","close-sheet")}<button type="submit" class="primary" disabled>Lưu thay đổi</button></div>
  </form>`);
  const form=byId("edit-crew"), name=form.elements.displayName, phone=form.elements.phoneNumber;
  const warning=byId("profile-warning"), submit=form.querySelector("button[type=submit]");
  function validate() {
    const n=name.value.trim(), p=phone.value.trim();
    const badPhone=p!==(u.phoneNumber||"")&&!/^\+?[0-9]{7,15}$/.test(p);
    warning.textContent=!n?"Nhập tên hiển thị.":badPhone?"Nhập từ 7 đến 15 chữ số, có thể bắt đầu bằng dấu +.":"";
    warning.hidden=!warning.textContent;
    name.setAttribute("aria-invalid",String(!n));
    phone.setAttribute("aria-invalid",String(badPhone));
    submit.disabled=!online||!warning.hidden||(n===u.displayName&&p===(u.phoneNumber||""));
  }
  form.addEventListener("input",validate);
  if(!online) name.disabled=phone.disabled=true;
  form.addEventListener("submit",event=>{
    event.preventDefault();
    validate();
    if(submit.disabled) return;
    u.displayName=name.value.trim().replace(/\s+/g," ");
    if(phone.value.trim()!==(u.phoneNumber||"")) {
      u.phoneNumber=phone.value.trim();
      u.phoneNumberConfirmed=false;
    }
    saveProfilePreview(opener,"Đã cập nhật hồ sơ mẫu");
  });
}

function showPortrait() {
  openSheet("Ảnh đại diện",`<div class="portrait-editor">
    <div class="portrait-large">${portraitContent()}</div>
    ${hint("Ảnh chỉ hiển thị trong bản mẫu đến khi tải lại trang.")}
    <input id="portrait-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
    <small id="portrait-message" role="status" hidden></small>
    ${button(icon("portrait")+(previewPortrait?"Chọn ảnh khác":"Chọn ảnh từ máy"),"portrait-pick","","primary")}
    ${previewPortrait?button(icon("pencil")+"Căn chỉnh ảnh","portrait-adjust")+button("Gỡ ảnh đại diện","portrait-remove","","plain"):""}
    <small>JPG, PNG hoặc WebP</small>
  </div>`);
  const input=byId("portrait-file"), message=byId("portrait-message");
  input.onchange=async()=>{
    const file=input.files[0];
    input.value="";
    if(!file) return;
    message.hidden=false;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)) {
      message.textContent="Chọn tệp JPG, PNG hoặc WebP.";
      return;
    }
    message.textContent="Đang mở ảnh…";
    const picker=sheet.querySelector('[data-action="portrait-pick"]');
    picker.disabled=true;
    try { await cropPortrait({file},input); }
    catch { message.textContent="Không đọc được ảnh. Hãy chọn ảnh khác."; }
    finally { picker.disabled=false; }
  };
}
async function cropPortrait(source,origin) {
  const photo=new Image();
  const url=URL.createObjectURL(source.file);
  try { photo.src=url; await photo.decode(); }
  finally { URL.revokeObjectURL(url); }
  if(!sheet.open||!origin.isConnected) return;
  openSheet("Căn chỉnh ảnh",`<div class="portrait-editor">
    <canvas id="portrait-crop" width="512" height="512" tabindex="0" aria-label="Kéo ảnh hoặc dùng phím mũi tên để căn chỉnh"></canvas>
    ${hint("Kéo ảnh để căn vào khung tròn.")}
    <div class="portrait-tools"><input id="portrait-zoom" aria-label="Phóng to ảnh" type="range" min="1" max="4" step="0.05" value="1">
    ${button(icon("refresh"),"portrait-rotate","","secondary-button",'aria-label="Xoay ảnh 90 độ"')}</div>
    <div class="pair">${button("Quay lại","portrait")}${primary("Dùng ảnh","portrait-save")}</div>
  </div>`);
  const canvas=byId("portrait-crop"), ctx=canvas.getContext("2d"), zoom=byId("portrait-zoom");
  const size=canvas.width, half=size/2;
  let {x=0,y=0,turn=0}=source, drag;
  zoom.value=source.zoom||1;
  function draw() {
    const scale=size/Math.min(photo.width,photo.height)*Number(zoom.value);
    const bound=(v,dim)=>Math.sign(v)*Math.min(Math.abs(v),Math.max(0,(dim*scale-size)/2));
    x=bound(x,turn%2?photo.height:photo.width);
    y=bound(y,turn%2?photo.width:photo.height);
    ctx.clearRect(0,0,size,size);
    ctx.save();
    ctx.translate(half+x,half+y);
    ctx.rotate(turn*Math.PI/2);
    ctx.scale(scale,scale);
    ctx.drawImage(photo,-photo.width/2,-photo.height/2);
    ctx.restore();
  }
  draw();
  zoom.oninput=draw;
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return;
    x+=(e.clientX-drag.x)*size/canvas.clientWidth;
    y+=(e.clientY-drag.y)*size/canvas.clientWidth;
    drag.x=e.clientX; drag.y=e.clientY; draw();
  };
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[e.key];
    if(!delta) return;
    e.preventDefault(); x+=delta[0]; y+=delta[1]; draw();
  };
  sheet.querySelector('[data-action="portrait-rotate"]').onclick=()=>{turn=(turn+1)%4;x=y=0;draw();};
  sheet.querySelector('[data-action="portrait-save"]').onclick=()=>{
    previewPortrait=canvas.toDataURL("image/png");
    portraitSource={file:source.file,x,y,turn,zoom:zoom.value};
    saveProfilePreview("portrait","Đã đổi ảnh trong bản mẫu");
  };
  sheet.addEventListener("close",()=>{if(canvas.isConnected) byId("sheet-content").replaceChildren();},{once:true});
}
Object.assign(actions,{
  "profile-tasks":showProfileTasks,
  "profile-detail"(b) {
    const {group,value}=b.dataset, scroll=sheet.scrollTop;
    detail(keyOf(taskBy(value)));
    byId("sheet-content").insertAdjacentHTML("beforeend",
      button(icon("left")+"Về danh sách","profile-tasks",group,"plain",'data-task="'+value+'" data-scroll="'+scroll+'"'));
  },
  "profile-phone"(){
    editProfile();
    if(online) byId("edit-crew").elements.phoneNumber.focus();
  },
  "profile-edit":editProfile, portrait:showPortrait,
  "portrait-pick":()=>byId("portrait-file").click(),
  "portrait-adjust":b=>cropPortrait(portraitSource,b).catch(()=>{
    if(!b.isConnected) return;
    byId("portrait-message").hidden=false;
    byId("portrait-message").textContent="Không mở được ảnh gốc. Hãy chọn lại ảnh.";
  }),
  "portrait-remove":()=>openSheet("Gỡ ảnh đại diện?",hint("Hồ sơ sẽ dùng lại hình đại diện mặc định.")+
    '<div class="pair">'+button("Hủy","portrait")+primary("Gỡ ảnh","portrait-clear")+'</div>'),
  "portrait-clear"(){ previewPortrait=""; portraitSource=undefined; saveProfilePreview("portrait","Đã gỡ ảnh trong bản mẫu"); }
});
