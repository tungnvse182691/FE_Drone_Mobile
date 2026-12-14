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

function portraitContent() {
  if(previewPortrait) return '<img alt="Ảnh đại diện" src="'+previewPortrait+'">';
  const words=crewProfile.displayName.split(" ");
  const initial=word=>Array.from(word)[0];
  return escapeText((words.length>1?initial(words[0]):"")+initial(words.at(-1))).toLocaleUpperCase("vi");
}
function profile() {
  const u=crewProfile, dark=document.documentElement.dataset.theme==="dark";
  const row=(symbol,label,value,note="")=>`<div class="contact-row"><span class="glyph">${icon(symbol)}</span>
    <div><small>${label}</small><b>${escapeText(value||"Chưa cập nhật")}</b>${note?"<small>"+note+"</small>":""}</div></div>`;
  const done=buildDemoTasks(today).filter(t=>t.status==="completed").length;
  return `<section class="panel profile-hero">
    ${button(portraitContent()+'<span>'+icon("camera")+'</span>',"portrait","","profile-avatar",'aria-label="Xem và chỉnh sửa ảnh đại diện"')}
    <div class="profile-name"><h2>${escapeText(u.displayName)}</h2>
    <p>${u.roleCode==="REPAIR_CREW"?"Đội sửa chữa":escapeText(u.roleCode)}</p>
    <span class="badge" data-tone="${u.status==="ACTIVE"?"success":"neutral"}">${u.status==="ACTIVE"?icon("check")+"Đang hoạt động":escapeText(u.status)}</span></div>
    <div class="profile-count">${icon("check")}Đã hoàn thành <strong>${done} nhiệm vụ</strong></div>
  </section>
  <section class="panel profile-info">
    <div class="section-top"><h2>Thông tin cá nhân</h2>${button(icon("pencil")+"Sửa","profile-edit","","text-button",'aria-label="Sửa thông tin cá nhân"')}</div>
    ${row("person","Tên đăng nhập",u.username)}
    ${row("mail","Email đăng nhập",u.email)}
    ${row("phone","Số điện thoại",u.phoneNumber,u.phoneNumber?(u.phoneNumberConfirmed?"Đã xác minh":"Chưa xác minh"):"")}
  </section>
  <section class="panel profile-settings">
    ${button('<span class="glyph">'+icon("moon")+'</span><span class="grow"><b>Chế độ tối</b></span><span class="theme-switch"></span>',"appearance","","item",'id="profile-theme" role="switch" aria-checked="'+dark+'"')}
    ${item("sync","Đồng bộ",queue.length?queue.length+" mục chờ gửi":"Hàng đợi trống","nav","sync")}
  </section>`;
}

function saveProfilePreview(opener,message) {
  refreshForm();
  sheetOpener=document.querySelector('[data-action="'+opener+'"]');
  dismiss();
  toast(message);
}
function editProfile() {
  const u=crewProfile;
  openSheet("Thông tin cá nhân",`<form id="edit-crew" novalidate>
    <label>Tên hiển thị<input name="displayName" required maxlength="200" autocomplete="off" value="${escapeText(u.displayName)}"></label>
    <label>Số điện thoại<input name="phoneNumber" type="tel" autocomplete="off" placeholder="Thêm số điện thoại" value="${escapeText(u.phoneNumber||"")}"></label>
    <small id="profile-warning" role="alert" hidden></small>
    <div class="account-readonly">
      ${line("Tên đăng nhập",escapeText(u.username))}
      ${line("Email đăng nhập",escapeText(u.email||"Chưa cập nhật"))}
      <details><summary>Mã người dùng</summary><small>${u.userId}</small></details>
    </div>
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
    saveProfilePreview("profile-edit","Đã cập nhật hồ sơ mẫu");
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
  "profile-edit":editProfile, portrait:showPortrait,
  "portrait-pick":()=>byId("portrait-file").click(),
  "portrait-adjust":b=>cropPortrait(portraitSource,b).catch(()=>{
    if(!b.isConnected) return;
    byId("portrait-message").hidden=false;
    byId("portrait-message").textContent="Không mở được ảnh gốc. Hãy chọn lại ảnh.";
  }),
  "portrait-remove":()=>openSheet("Gỡ ảnh đại diện?",hint("Hồ sơ sẽ hiển thị chữ cái đầu của tên.")+
    '<div class="pair">'+button("Hủy","portrait")+primary("Gỡ ảnh","portrait-clear")+'</div>'),
  "portrait-clear"(){ previewPortrait=""; portraitSource=undefined; saveProfilePreview("portrait","Đã gỡ ảnh trong bản mẫu"); }
});
