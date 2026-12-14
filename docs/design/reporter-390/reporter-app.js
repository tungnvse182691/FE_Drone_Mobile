"use strict";

/* Interactive 390 px Reporter preview built directly on ../shared-390/roadguard-shell.js (RG.*).
   Implements RoadGuard B3/B4 R3 MOBILE contracts: M11, M12, M13, M14, M20-M24 + Feedback + Profile. */

const byId = id => document.getElementById(id);
const sheet = byId("sheet");
const sheetTitle = byId("sheet-title");
const sheetContent = byId("sheet-content");
const toastEl = byId("toast");
const announcer = byId("announcer");

let toastTimer = null;
let lastFocusEl = null;
let previewPortrait = "";
let portraitSource = null;

function newDraft(num = 1) {
  return {
    draftNum: num,
    idempotencyKey: `idem-rpt-${num}-${Date.now().toString(36)}`,
    description: "",
    gpsMode: "ok", // ok (18 m) | weak (75 m) | none
    photos: [],    // { id, src, locationSource, accuracyMeters, verified, status }
    uploading: false,
    uploadPercent: 0,
    error: null
  };
}

const state = {
  reports: createInitialReports(),
  profile: { ...REPORTER_PROFILE },
  screen: "home",            // home | report | track | account | detail | supplement | uploads
  prevTab: "home",
  prevScrollY: 0,
  reportId: "rpt-017-uuid",
  filters: { group: "active", status: "all", progress: "all", search: "" },
  scenario: "ready",         // ready | loading | empty | error | forbidden
  offline: false,
  draft: newDraft(1),
  draftCounter: 1,
  suppDraft: { description: "", photos: [], gpsMode: "ok", error: null, conflict: null },
  pendingUploads: [],        // offline or in-flight M20-M24 items
  nextReportSeq: 23,
  busy: false
};

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2800);
  announcer.textContent = "";
  requestAnimationFrame(() => { announcer.textContent = msg; });
}

function reportById(id) {
  return state.reports.find(r => r.id === id) || state.reports[0];
}

function needSupplementReports() {
  return state.reports
    .filter(r => r.supplementRequest != null)
    .sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
}

function openSheet(title, html, triggerEl = null) {
  lastFocusEl = triggerEl || document.activeElement;
  sheetTitle.textContent = title;
  sheetContent.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}

function closeSheet() {
  if (sheet.open) sheet.close();
  if (lastFocusEl && typeof lastFocusEl.focus === "function") {
    try { lastFocusEl.focus(); } catch { /* ignore */ }
  }
}

/* ---------- Topbar & Dock ---------- */

function updateTopbarAndDock() {
  const backBtn = byId("back-btn");
  const noticesBtn = byId("notices-btn");
  const titleEl = byId("page-title");
  const subEl = byId("subhead");
  const dock = byId("dock");
  const offlineBanner = byId("offline-banner");

  const isSub = ["detail", "supplement", "uploads", "map"].includes(state.screen);
  backBtn.hidden = !isSub;
  noticesBtn.hidden = isSub;
  dock.hidden = state.screen === "map";
  document.body.dataset.screen = state.screen === "map" ? "task-map" : state.screen;

  const dateLine = `${WEEKDAYS[weekdayIdx(TODAY)]}, ${shortDate(TODAY)} · Bản mẫu Reporter`;
  if (state.screen === "home") {
    titleEl.textContent = `Chào ${state.profile.shortName}!`;
    subEl.textContent = dateLine;
  } else if (state.screen === "report") {
    titleEl.textContent = "Gửi phản ánh";
    subEl.textContent = `Nháp #${state.draft.draftNum} · 1 lỗi = 1 điểm GPS`;
  } else if (state.screen === "track") {
    titleEl.textContent = "Phản ánh của tôi";
    subEl.textContent = dateLine;
  } else if (state.screen === "account") {
    titleEl.textContent = "Tài khoản";
    subEl.textContent = state.profile.roleLabel;
  } else if (state.screen === "detail") {
    const r = reportById(state.reportId);
    titleEl.textContent = r.code;
    subEl.textContent = `Gửi lúc ${fmtTimed(r.createdAt)}`;
  } else if (state.screen === "supplement") {
    const r = reportById(state.reportId);
    titleEl.textContent = "Bổ sung phản ánh";
    subEl.textContent = `${r.code} · Giữ cùng reportId (M14)`;
  } else if (state.screen === "uploads") {
    titleEl.textContent = "Hàng đợi ảnh";
    subEl.textContent = "Tải ảnh Reporter (M20–M24)";
  } else if (state.screen === "map") {
    titleEl.textContent = "Bản đồ vị trí phản ánh";
    subEl.textContent = `${state.reports.length} vị trí GPS của tôi · MapLibre`;
  }

  const activeTab = isSub ? state.prevTab : state.screen;
  dock.querySelectorAll("[data-action='nav']").forEach(btn => {
    if (btn.dataset.value === activeTab) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  const suppCount = needSupplementReports().length;
  const badge = byId("queue-count");
  if (badge) {
    badge.hidden = suppCount === 0;
    badge.textContent = String(suppCount);
  }

  if (state.offline) {
    offlineBanner.hidden = false;
    offlineBanner.innerHTML = `${RG.icon("offline")}<span>Đang mất mạng · Giữ bản nháp phản ánh trên thiết bị</span>`;
  } else {
    offlineBanner.hidden = true;
  }
}

/* ---------- Illustrations ---------- */

function reporterSceneSvg() {
  return `<div class="reporter-scene" aria-hidden="true">
    <svg viewBox="0 0 210 116" fill="none">
      <circle cx="158" cy="28" r="18" fill="currentColor" opacity="0.10"/>
      <path d="M18 116 Q76 84 134 92 T210 74 L210 116 Z" fill="var(--ridge)" opacity="0.48"/>
      <path d="M44 116 L118 82 L210 82 L210 116 Z" fill="var(--bank)" opacity="0.32"/>
      <path d="M62 116 L124 85 L168 85 L128 116 Z" fill="var(--ink)" opacity="0.18"/>
      <line x1="94" y1="114" x2="145" y2="87" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 5" opacity="0.65"/>
      <g transform="translate(114 26)">
        <rect x="10" y="14" width="44" height="30" rx="8" fill="var(--accent)"/>
        <path d="M22 14 L26 8 H38 L42 14" fill="var(--accent)"/>
        <circle cx="32" cy="29" r="9" fill="#ffffff" opacity="0.92"/>
        <circle cx="32" cy="29" r="4.5" fill="var(--ink)" opacity="0.72"/>
        <circle cx="48" cy="22" r="2.2" fill="#ffffff"/>
      </g>
    </svg>
  </div>`;
}

function reporterRoadSample(i) {
  const marks = [
    '<circle cx="36" cy="22" r="7" fill="var(--accent-surface)" stroke="var(--accent-ink)" stroke-width="1.6"/><circle cx="36" cy="22" r="2.5" fill="var(--accent-ink)"/>',
    '<rect x="22" y="15" width="28" height="17" rx="4" fill="var(--signal-bg)" stroke="var(--signal)" stroke-width="1.5"/><circle cx="36" cy="23.5" r="4" fill="var(--signal)"/>',
    '<path d="M24 25h24m-18-6 6-5 6 5" stroke="var(--info)" stroke-width="1.8"/>'
  ];
  return `<svg class="road-sample" viewBox="0 0 72 48" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    <path d="M4 24 39 8l29 14v7L33 45 4 31Z" fill="var(--input)"/>
    <path d="M4 24 39 8l29 14-35 16Z" fill="var(--surface)" stroke="var(--input)"/>
    <path d="m11 24 29-13m-8 24 29-13" stroke="var(--muted)" stroke-width="1.4" stroke-dasharray="6 4"/>
    ${marks[i]}</svg>`;
}

/* ---------- Report Row Card (exact Crew .task-row.panel) ---------- */

function progressText(r) {
  if (r.total > 0 && r.completed >= 0 && r.completed <= r.total) {
    return `${r.completed}/${r.total} hoàn tất`;
  }
  return "Đang tiếp nhận";
}

function reportCardHtml(r) {
  const st = REPORT_STATUS[r.routingStatus] || REPORT_STATUS.RECEIVED;
  const thumb = r.evidence[0]?.src || "../crew-390/road.jpg";
  return `<li><button type="button" class="task-row panel" data-action="open-detail" data-value="${RG.esc(r.id)}">
    <span class="task-visual">
      <img class="task-thumb" src="${thumb}" alt="">
      <i>${RG.icon(r.supplementRequest ? "alert" : "camera")}</i>
    </span>
    <span class="task-info">
      <span class="row-meta"><strong class="task-code mono">${RG.esc(r.code)}</strong>${RG.badge(st.tone, st.icon, st.title)}</span>
      <span class="task-title">${RG.esc(r.title)}</span>
      <span class="task-location">${RG.icon("pin")}<span>${RG.esc(r.locationLabel)}</span></span>
      <span class="deadline">${RG.icon("clock")}${fmtTimed(r.createdAt)} · ${progressText(r)}</span>
    </span>
  </button></li>`;
}

function reportListHtml(list) {
  return `<ul class="task-list">${list.map(reportCardHtml).join("")}</ul>`;
}

/* ---------- Screen: Home ---------- */

function renderHome() {
  const total = state.reports.length;
  const done = state.reports.filter(r => r.complete).length;
  const supp = needSupplementReports();
  const inProg = state.reports.filter(r => !r.complete && !r.supplementRequest).length;

  byId("home").innerHTML = `
    <section class="panel agenda" aria-label="Tổng quan phản ánh">
      <div id="agenda-progress">
        <div class="agenda-overview">
          <h2>Phản ánh của tôi</h2>
          <div><b>${done}/${total}</b><span>đã hoàn tất</span></div>
          <progress value="${done}" max="${Math.max(1, total)}" aria-label="Tiến độ ${done} trên ${total}"></progress>
        </div>
        ${reporterSceneSvg()}
      </div>
      <div class="summary">
        <button type="button" class="stat" data-action="open-supplement-list"><b>${RG.icon("alert")}${supp.length}</b>Cần bổ sung</button>
        <button type="button" class="stat" data-action="jump-track-active"><b>${RG.icon("clock")}${inProg}</b>Đang xử lý</button>
        <button type="button" class="stat" data-action="jump-track-done"><b>${RG.icon("checkCircle")}${done}</b>Hoàn tất</button>
      </div>
    </section>

    <div class="quick-links">
      <button type="button" class="quick-link primary" data-action="nav" data-value="report">
        ${RG.icon("camera")}Gửi phản ánh
      </button>
      <button type="button" class="quick-link" data-action="open-supplement-list" ${supp.length ? "" : "disabled"}>
        ${RG.icon("alert")}Bổ sung${supp.length ? `<b id="waiting-count">${supp.length}</b>` : ""}
      </button>
    </div>

    <section class="home-tasks" aria-labelledby="home-list-title">
      <div class="section-top list-heading">
        <h2 id="home-list-title">Phản ánh gần đây</h2>
        <button type="button" class="text-button" data-action="nav" data-value="track">Xem tất cả</button>
      </div>
      <div class="results">${reportListHtml(state.reports.slice(0, 3))}</div>
    </section>`;
}

/* ---------- Screen: Report Form (M11 + M20-M24 · R3 1 Report = 1 Defect = 1 GPS) ---------- */

function draftGpsState(mode) {
  if (mode === "weak") return { location: [106.568120, 10.740380], accuracyMeters: 75, tone: "danger", icon: "alert", label: "GPS ±75 m · Lệch" };
  if (mode === "none") return { location: null, accuracyMeters: null, tone: "danger", icon: "alert", label: "Mất GPS" };
  return { location: [106.567546, 10.739963], accuracyMeters: 18, tone: "success", icon: "pin", label: "GPS ±18 m" };
}

function renderReportForm() {
  const d = state.draft;
  const gps = draftGpsState(d.gpsMode);
  const firstPhoto = d.photos[0];
  const firstGpsOk = firstPhoto && firstPhoto.locationSource === "CAPTURE" && firstPhoto.accuracyMeters != null && firstPhoto.accuracyMeters <= 60;
  const allVerified = d.photos.length > 0 && d.photos.every(p => p.verified);
  const canSubmit = !state.busy && !d.uploading && firstGpsOk && allVerified && d.description.trim().length >= 10;

  const photosHtml = d.photos.length
    ? `<div class="photo-grid">${d.photos.map((p, idx) => {
        const isFirst = idx === 0;
        const ok = isFirst ? (p.locationSource === "CAPTURE" && p.accuracyMeters != null && p.accuracyMeters <= 60) : true;
        const tag = isFirst
          ? (p.accuracyMeters == null ? "Thiếu GPS" : `GPS ${p.accuracyMeters} m`)
          : "Ảnh phụ";
        return `<button type="button" class="photo-tile" data-action="remove-draft-photo" data-value="${idx}" aria-label="Xóa ảnh ${idx + 1}">
          <img src="${p.src}" alt="Ảnh ${idx + 1}">
          <span class="tile-tag ${isFirst ? (ok ? "ok" : "bad") : ""}">${tag}</span>
        </button>`;
      }).join("")}</div>`
    : `<p class="hint">Chưa có ảnh. Chụp ảnh đầu tiên tại hiện trường để gắn vị trí GPS (sai số 0–60 m).</p>`;

  const gpsAlert = firstPhoto && !firstGpsOk
    ? RG.note("danger", "alert", "Ảnh đầu tiên (evidence[0]) thiếu GPS hoặc sai số > 60 m. Vui lòng xóa ảnh đầu và chụp lại tại hiện trường — ảnh phụ không thay thế được GPS ảnh đầu.")
    : "";

  const uploadBox = d.uploading
    ? `<div class="panel block" aria-live="polite">
        <div class="row-meta"><strong>Đang tải ảnh (M20–M24)</strong><span class="mono">${d.uploadPercent}%</span></div>
        <div class="stage-bar${d.uploadPercent === 100 ? " done" : ""}"><span style="width:${d.uploadPercent}%"></span></div>
        <p class="hint">M20 mở phiên → M21 URL → PUT → M22 (202) → M23/M24 xác minh tệp.</p>
      </div>`
    : "";

  const coordText = gps.location
    ? `${gps.location[1].toFixed(6)}, ${gps.location[0].toFixed(6)}`
    : "Chưa có tọa độ";

  byId("report").innerHTML = `
    <section class="panel block">
      <div class="row-meta">
        <h2>Vị trí hiện tại</h2>
        ${RG.badge(gps.tone, gps.icon, gps.label)}
      </div>
      <div class="map-frame draft-map"><div id="draft-location-map" class="map-canvas"></div></div>
      <div class="gps-bar">
        <span class="mono">${coordText}</span>
        <button type="button" class="secondary-button" data-action="recenter-draft-gps">${RG.icon("pin")}Định vị lại</button>
      </div>
      <p class="hint">Kiểm tra chấm vị trí trên bản đồ khớp con đường bạn đang đứng trước khi chụp ảnh và gửi phản ánh.</p>
    </section>

    <section class="panel block">
      <div class="row-meta">
        <h2>Bằng chứng hiện trường</h2>
        ${RG.badge(firstGpsOk ? "success" : "warning", firstGpsOk ? "check" : "pin", firstGpsOk ? "GPS ảnh đầu đạt" : "Cần GPS ≤ 60 m")}
      </div>
      <p class="hint">Quy tắc R3: 1 phản ánh biểu diễn 1 lỗi và 1 điểm GPS tại ảnh đầu tiên (evidence[0]).</p>

      <label class="sheet-field">Mô phỏng GPS khi chụp ảnh đầu (chỉ bản mẫu)
        <select id="gps-sim-select">
          <option value="ok"${d.gpsMode === "ok" ? " selected" : ""}>GPS đạt (sai số 18 m · Hợp lệ)</option>
          <option value="weak"${d.gpsMode === "weak" ? " selected" : ""}>GPS yếu (sai số 75 m · Vượt 60 m)</option>
          <option value="none"${d.gpsMode === "none" ? " selected" : ""}>Mất tín hiệu GPS (không có tọa độ)</option>
        </select>
      </label>

      ${photosHtml}
      ${gpsAlert}

      <div class="pair">
        <button type="button" class="secondary-button" data-action="capture-first">${RG.icon("camera")}${d.photos.length ? "Chụp lại ảnh đầu" : "Chụp ảnh đầu"}</button>
        <button type="button" class="secondary-button" data-action="add-extra-photo" ${d.photos.length === 0 ? "disabled" : ""}>${RG.icon("plus")}Thêm ảnh phụ</button>
      </div>
    </section>

    <section class="panel block">
      <label>Mô tả hư hỏng (tối thiểu 10 ký tự)
        <textarea id="report-desc" class="text-area" placeholder="Mô tả vị trí, kích thước ước lượng và mức độ ảnh hưởng giao thông...">${RG.esc(d.description)}</textarea>
      </label>
      ${d.error ? RG.note("danger", "alert", RG.esc(d.error)) : ""}
      ${uploadBox}
      <button type="button" class="primary" data-action="submit-report" ${canSubmit ? "" : "disabled"}>
        ${state.offline ? "Lưu nháp phản ánh trên máy" : "Gửi phản ánh (M11)"}
      </button>
      <div class="pair">
        <button type="button" class="secondary-button" data-action="new-defect-report">${RG.icon("plusCircle")}Thêm lỗi mới</button>
        <button type="button" class="plain" data-action="sim-m11-409">Thử lỗi 409</button>
      </div>
      <p class="hint">“Thêm ảnh phụ” giữ nguyên nháp hiện tại. “Thêm lỗi phản ánh” tạo nháp độc lập và khóa gửi mới (không gộp theo GPS).</p>
    </section>`;

  byId("gps-sim-select")?.addEventListener("change", ev => {
    state.draft.gpsMode = ev.target.value;
    render();
  });

  requestAnimationFrame(() => mountUserLocationMap("draft-location-map", gps.location, gps.accuracyMeters, true));
}

/* ---------- Screen: Track (be_get_reports) ---------- */

function filteredReports() {
  const q = state.filters.search.trim().toLowerCase();
  return state.reports.filter(r => {
    const st = REPORT_STATUS[r.routingStatus] || REPORT_STATUS.RECEIVED;
    if (state.filters.group !== "all" && st.group !== state.filters.group) return false;
    if (state.filters.status !== "all" && r.routingStatus !== state.filters.status) return false;
    if (state.filters.progress === "supplement" && !r.supplementRequest) return false;
    if (state.filters.progress === "complete" && !r.complete) return false;
    if (q) {
      const hay = `${r.code} ${r.title} ${r.description} ${r.locationLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTrack() {
  const supp = needSupplementReports();
  const inboxHtml = supp.length && state.scenario === "ready"
    ? `<div id="task-inbox">
        <button type="button" class="panel item intake" data-action="open-supplement-list">
          <span class="glyph">${RG.icon("alert")}</span>
          <span class="grow"><b>${supp.length} phản ánh cần bổ sung</b><small>Giữ cùng reportId · M14</small></span>
          ${RG.icon("right")}
        </button>
      </div>`
    : "";

  const stLabels = { NEEDS_SUPPLEMENT: "Cần bổ sung", IN_PROGRESS: "Đang xử lý", RECEIVED: "Đã tiếp nhận", COMPLETED: "Đã hoàn tất" };
  const prLabels = { supplement: "Có yêu cầu bổ sung", complete: "Đã hoàn tất (complete)" };
  const activeLabels = [];
  if (state.filters.status !== "all") activeLabels.push(stLabels[state.filters.status] || state.filters.status);
  if (state.filters.progress !== "all") activeLabels.push(prLabels[state.filters.progress] || state.filters.progress);

  let bodyHtml = "";
  if (state.scenario === "loading") {
    bodyHtml = `<div class="loading panel" role="status"><p>Đang tải phản ánh…</p><span class="skeleton-line"></span><span class="skeleton-line"></span><button type="button" class="text-button" data-action="reset-scenario">Xem kết quả tải mẫu</button></div>`;
  } else if (state.scenario === "forbidden") {
    bodyHtml = RG.emptyState("Phiên đăng nhập đã thay đổi (403)", "Dữ liệu phản ánh của phiên cũ đã được xóa khỏi màn hình.", `<button type="button" class="secondary-button" data-action="reset-scenario">Khôi phục phiên mẫu</button>`);
  } else if (state.scenario === "error") {
    bodyHtml = RG.emptyState("Chưa tải được danh sách", "Kết nối máy chủ bị gián đoạn. Không hiển thị nhầm là danh sách trống.", `<button type="button" class="primary" data-action="reset-scenario">Thử lại</button>`);
  } else if (state.scenario === "empty") {
    bodyHtml = RG.emptyState("Chưa có phản ánh nào", "Bấm Gửi phản ánh để ghi nhận hư hỏng mặt đường đầu tiên.");
  } else {
    const list = filteredReports();
    if (!list.length) {
      const searchOnly = activeLabels.length === 0 && Boolean(state.filters.search.trim());
      bodyHtml = RG.emptyState("Không có phản ánh", "Không có phản ánh nào khớp điều kiện đang chọn.",
        searchOnly ? `<button type="button" class="text-button" data-action="clear-filters">Xóa bộ lọc</button>` : "");
    } else {
      bodyHtml = reportListHtml(list);
    }
  }

  byId("track").innerHTML = `
    ${inboxHtml}
    <div class="search-controls">
      <label class="search-field">
        <span class="sr-only">Tìm mã hoặc mô tả phản ánh</span>
        <span>${RG.icon("search")}</span>
        <input id="track-search" type="search" value="${RG.esc(state.filters.search)}" placeholder="Tìm mã hoặc mô tả" autocomplete="off" maxlength="100">
      </label>
      <button type="button" class="icon-button control" data-action="refresh-track" aria-label="Tải lại">${RG.icon("refresh")}</button>
      <button type="button" class="icon-button control${activeLabels.length ? " is-filtered" : ""}" id="filter-toggle" data-action="open-filters" aria-label="Bộ lọc">${RG.icon("filter")}</button>
    </div>

    <div class="segments" role="group" aria-label="Nhóm phản ánh">
      <button type="button" data-action="segment" data-value="active" aria-pressed="${state.filters.group === "active"}">Đang mở</button>
      <button type="button" data-action="segment" data-value="done" aria-pressed="${state.filters.group === "done"}">Hoàn tất</button>
      <button type="button" data-action="segment" data-value="all" aria-pressed="${state.filters.group === "all"}">Tất cả</button>
    </div>

    ${RG.activeFiltersHtml(activeLabels)}
    <div class="results">${bodyHtml}</div>`;
}

/* ---------- Screen: Report Detail (M12 + M13 + Feedback) ---------- */

function reportTimelineSteps(r) {
  const hasRatio = r.total > 0 && r.completed >= 0 && r.completed <= r.total;
  const step2State = r.supplementRequest ? "warn" : (r.routingStatus === "RECEIVED" && !r.dispatched ? "current" : "done");
  const step2Sub = r.supplementRequest
    ? "Cần bổ sung bằng chứng (M14)"
    : (step2State === "current" ? "Đang chờ đối chiếu vị trí & bằng chứng" : "Đã tiếp nhận hợp lệ");
  const step3State = r.complete || r.dispatched ? "done" : "pending";
  const step3Sub = step3State === "done" ? "Đã điều phối & kiểm tra hiện trường" : "Chưa tới bước này";
  const step4State = r.complete ? "done" : (r.routingStatus === "IN_PROGRESS" ? "current" : "pending");
  const step4Sub = r.complete
    ? (hasRatio ? `Hoàn tất ${r.completed}/${r.total} mục công bố` : "Đã sửa chữa")
    : (step4State === "current" ? (hasRatio ? `Tiến độ ${r.completed}/${r.total} mục công bố` : "Đang xử lý tại hiện trường") : "Chờ điều phối sửa chữa");
  const step5State = r.complete ? "done" : "pending";
  const step5Sub = r.complete ? "Đã nghiệm thu · Có thể đánh giá 1–5 sao" : "Chỉ xác nhận khi complete = true";

  return [
    { title: "1. Đã gửi phản ánh", sub: fmtTimed(r.createdAt), state: "done" },
    { title: "2. Tiếp nhận & đối chiếu", sub: step2Sub, state: step2State },
    { title: "3. Khảo sát / đo hiện trường", sub: step3Sub, state: step3State },
    { title: "4. Sửa chữa tại hiện trường", sub: step4Sub, state: step4State },
    { title: "5. Nghiệm thu & hoàn tất", sub: step5Sub, state: step5State }
  ];
}

function renderReportDetail() {
  const r = reportById(state.reportId);
  const st = REPORT_STATUS[r.routingStatus] || REPORT_STATUS.RECEIVED;
  const hasRatio = r.total > 0 && r.completed >= 0 && r.completed <= r.total;

  const progressCard = `<section class="panel block">
    <div class="row-meta">
      <h2>Tiến trình xử lý (M12/M13)</h2>
      ${RG.badge(r.complete ? "success" : r.supplementRequest ? "warning" : "info", r.complete ? "check" : r.supplementRequest ? "alert" : "clock", r.complete ? "Đã hoàn tất" : (hasRatio ? `${r.completed}/${r.total} hoàn tất` : "Đang tiếp nhận"))}
    </div>
    ${RG.stepperHtml(reportTimelineSteps(r), "Tiến trình phản ánh")}
    ${hasRatio ? `<progress value="${r.completed}" max="${r.total}" aria-label="Tiến độ ${r.completed} trên ${r.total}"></progress>` : `<p class="hint">Chưa có mục xử lý được công bố (không tự suy complete từ 0/0).</p>`}
    ${r.items.length ? `<div class="task-facts">${r.items.map(it => RG.line(it.publicRef, RG.esc(it.status))).join("")}</div>` : ""}
    ${!r.complete && hasRatio ? `<p class="hint">Báo cáo chỉ hoàn tất khi tất cả mục công bố đạt complete = true từ máy chủ.</p>` : ""}
  </section>`;

  const suppBanner = r.supplementRequest
    ? `<section class="panel block">
        ${RG.note("warning", "alert", `<strong>Yêu cầu bổ sung</strong><br>${RG.esc(r.supplementRequest.message)}`)}
        <button type="button" class="primary" data-action="open-supplement">Bổ sung vào báo cáo ${RG.esc(r.code)} (M14)</button>
      </section>`
    : "";

  const ratingCard = r.complete
    ? `<section class="panel block">
        <h2>Đánh giá kết quả sửa chữa</h2>
        ${r.rating
          ? RG.note("success", "check", `Bạn đã đánh giá <strong>${r.rating}/5 sao</strong>${r.feedbackNote ? ` · “${RG.esc(r.feedbackNote)}”` : ""}.`)
          : `<p class="hint">Phản ánh đã hoàn tất. Bạn có thể đánh giá chất lượng xử lý (1–5 sao).</p>
             <div class="stars" role="group" aria-label="Chọn số sao">
               ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="star-btn" data-action="pick-star" data-value="${n}" aria-label="${n} sao" aria-pressed="${(state.tempStar || 0) >= n}">${RG.icon("star")}</button>`).join("")}
             </div>
             <textarea id="feedback-note" class="text-area" style="min-height:68px" placeholder="Góp ý ngắn (không bắt buộc)...">${RG.esc(state.tempFeedback || "")}</textarea>
             <button type="button" class="primary" data-action="submit-rating" ${state.tempStar ? "" : "disabled"}>Gửi đánh giá</button>`}
      </section>`
    : "";

  const [lon, lat] = r.location || [106.567546, 10.739963];
  const accM = r.evidence[0]?.accuracyMeters;
  byId("workspace").innerHTML = `<div class="screen-stack">
    <section class="panel repair-overview">
      <div class="repair-map">
        <div id="rpt-detail-map" class="map-canvas" aria-label="Bản đồ vị trí ${RG.esc(r.code)}"></div>
        <span class="repair-place">${RG.icon("pin")}<span>${RG.esc(r.locationLabel)}</span></span>
        <button type="button" class="repair-expand" data-action="open-rpt-map" data-value="${RG.esc(r.id)}" aria-label="Mở rộng bản đồ">${RG.icon("expand")}<span>Bản đồ</span></button>
      </div>
      <div class="repair-stats">
        <div class="row-meta"><strong class="task-code mono">${RG.esc(r.code)}</strong>${RG.badge(st.tone, st.icon, st.title)}</div>
        <strong>${RG.esc(r.title)}</strong>
        <p>${RG.esc(r.description)}</p>
        <div class="task-facts">
          ${RG.line("Tọa độ GPS (evidence[0])", `<span class="mono">${lat.toFixed(6)}, ${lon.toFixed(6)}</span>`)}
          ${RG.line("Sai số GPS lúc chụp", accM != null ? `± ${accM} m (hợp lệ ≤ 60 m)` : "Chưa có GPS")}
          ${RG.line("Thời điểm gửi", fmtTimed(r.createdAt))}
        </div>
      </div>
    </section>

    ${suppBanner}
    ${progressCard}

    <section class="panel block">
      <h2>Ảnh gốc (${r.evidence.length})</h2>
      <div class="photo-grid">
        ${r.evidence.map((e, i) => `<button type="button" class="photo-tile" data-action="view-photo" data-src="${e.src}" data-note="${RG.esc(e.note)}"><img src="${e.src}" alt="Ảnh gốc ${i + 1}"><span class="tile-tag ok">${i === 0 ? "GPS gốc" : "Ảnh phụ"}</span></button>`).join("")}
      </div>
      ${r.supplements.length ? `<h3>Ảnh đã bổ sung (${r.supplements.length})</h3>
        <div class="photo-grid">${r.supplements.map((e, i) => `<button type="button" class="photo-tile" data-action="view-photo" data-src="${e.src}" data-note="${RG.esc(e.note)}"><img src="${e.src}" alt="Ảnh bổ sung ${i + 1}"><span class="tile-tag">Bổ sung</span></button>`).join("")}</div>` : ""}
    </section>

    ${ratingCard}
  </div>`;

  mountReporterMap("rpt-detail-map", [r], r.id, false);
}

function renderReporterMap() {
  const focus = state.mapFocusReportId ? reportById(state.mapFocusReportId) : null;
  const focusCard = focus ? (() => {
    const st = REPORT_STATUS[focus.routingStatus] || REPORT_STATUS.RECEIVED;
    const [lon, lat] = focus.location || [106.567546, 10.739963];
    const acc = focus.evidence[0]?.accuracyMeters;
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}&travelmode=driving`;
    return `<section class="panel block" aria-live="polite">
      <div class="row-meta"><strong class="task-code mono">${RG.esc(focus.code)}</strong>${RG.badge(st.tone, st.icon, st.title)}</div>
      <strong>${RG.esc(focus.title)}</strong>
      <div class="task-facts">
        ${RG.line("Vị trí", RG.esc(focus.locationLabel))}
        ${RG.line("Tọa độ GPS (WGS84)", `<span class="mono">${lat.toFixed(6)}, ${lon.toFixed(6)}</span>`)}
        ${RG.line("Sai số GPS", acc != null ? `± ${acc} m` : "Thiếu GPS")}
      </div>
      <div class="pair">
        <button type="button" class="secondary-button" data-action="fit-all-rpt-pins">${RG.icon("map")} Xem tất cả</button>
        <button type="button" class="primary" data-action="open-detail" data-value="${RG.esc(focus.id)}">Xem chi tiết</button>
      </div>
      <a class="secondary-button" href="${gmapsUrl}" target="_blank" rel="noopener noreferrer">${RG.icon("arrow")} Mở trên Google Maps</a>
    </section>`;
  })() : "";

  byId("workspace").innerHTML = `<div class="screen-stack">
    <div class="map-full">
      <div id="rpt-full-map" class="map-canvas" aria-label="Bản đồ các vị trí phản ánh của tôi"></div>
      <span class="repair-place">${RG.icon("pin")}<span>${state.reports.length} vị trí GPS của tôi</span></span>
    </div>
    ${focusCard}
    <section class="panel repair-list" aria-label="Danh sách vị trí GPS phản ánh">
      ${state.reports.map((r, idx) => {
        const [lon, lat] = r.location || [106.567546, 10.739963];
        const active = state.mapFocusReportId === r.id;
        const st = REPORT_STATUS[r.routingStatus] || REPORT_STATUS.RECEIVED;
        return `<button type="button" class="repair-row" data-state="${active ? "danger" : r.complete ? "success" : "warning"}" data-action="select-rpt-pin" data-value="${RG.esc(r.id)}">
          <span class="repair-symbol"><strong>${idx + 1}</strong></span>
          <span class="repair-copy">
            <span class="row-meta"><strong>${RG.esc(r.code)} · ${RG.esc(r.title)}</strong>${RG.badge(st.tone, st.icon, st.title)}</span>
            <small class="mono">${lat.toFixed(6)}, ${lon.toFixed(6)} · ±${r.evidence[0]?.accuracyMeters ?? "?"} m</small>
          </span>
          ${RG.icon("right")}
        </button>`;
      }).join("")}
    </section>
    <p class="hint">Chỉ hiển thị tọa độ GPS từ các phản ánh của chính tài khoản này (không hiển thị điểm của người báo khác hoặc điểm chưa công bố).</p>
  </div>`;

  mountReporterMap("rpt-full-map", state.reports, state.mapFocusReportId || null, true, id => {
    state.mapFocusReportId = id;
    renderReporterMap();
  });
}

/* ---------- Screen: Supplement (M14 into SAME reportId) ---------- */

function renderSupplement() {
  const r = reportById(state.reportId);
  const s = state.suppDraft;
  const firstOk = s.photos[0] && s.photos[0].accuracyMeters != null && s.photos[0].accuracyMeters <= 60;
  const canSend = !state.offline && firstOk && !s.conflict;

  byId("workspace").innerHTML = `<div class="screen-stack">
    <section class="panel block">
      <div class="row-meta"><strong class="task-code mono">${RG.esc(r.code)}</strong>${RG.badge("warning", "alert", "Bổ sung M14")}</div>
      ${RG.note("warning", "alert", RG.esc(r.supplementRequest?.message || "Yêu cầu bổ sung đã đóng."))}
      <h3>Ảnh gốc giữ nguyên (${r.evidence.length})</h3>
      <div class="photo-grid">
        ${r.evidence.map(e => `<div class="photo-tile"><img src="${e.src}" alt="Ảnh gốc"><span class="tile-tag ok">Ảnh gốc</span></div>`).join("")}
      </div>
    </section>

    <section class="panel block">
      <h2>Ảnh bổ sung mới (M20–M24)</h2>
      <p class="hint">Gửi vào cùng báo cáo ${RG.esc(r.code)} với If-Match từ M12 (không tạo báo cáo mới M11). Ảnh đầu bộ bổ sung cần GPS 0–60 m.</p>
      ${s.photos.length
        ? `<div class="photo-grid">${s.photos.map((p, i) => `<button type="button" class="photo-tile" data-action="remove-supp-photo" data-value="${i}"><img src="${p.src}" alt="Ảnh bổ sung"><span class="tile-tag ${p.accuracyMeters <= 60 ? "ok" : "bad"}">GPS ${p.accuracyMeters} m</span></button>`).join("")}</div>`
        : `<p class="hint">Chưa có ảnh bổ sung.</p>`}
      <button type="button" class="secondary-button" data-action="add-supp-photo">${RG.icon("camera")}Chụp ảnh bổ sung có GPS (16 m)</button>
      <label>Ghi chú bổ sung
        <textarea id="supp-desc" class="text-area" style="min-height:72px" placeholder="Mô tả thêm mốc tuyến hoặc góc chụp...">${RG.esc(s.description)}</textarea>
      </label>
      ${s.error ? RG.note("danger", "alert", RG.esc(s.error)) : ""}
      ${state.offline ? RG.note("warning", "offline", "Đang mất mạng · Giữ nháp bổ sung trên thiết bị, kết nối lại để gửi M14.") : ""}
      <button type="button" class="primary" data-action="submit-supplement" ${canSend ? "" : "disabled"}>Gửi bổ sung (M14)</button>
      <div class="pair">
        <button type="button" class="secondary-button" data-action="sim-m14-412">Thử lỗi 412</button>
        <button type="button" class="secondary-button" data-action="sim-m14-409">Thử 409 (W08)</button>
      </div>
    </section>
  </div>`;
}

/* ---------- Screen: Uploads Queue (M20-M24 · 1:1 Dong-bo.png via RG.syncScreenHtml) ---------- */

function renderUploads() {
  const pending = state.pendingUploads.length;
  const draftCount = state.draft.photos.length ? 1 : 0;
  const guideCard = `<section class="panel policy-preview">
    <button type="button" class="policy-open" data-action="reporter-guide" data-value="0">
      ${RG.icon("book")}<strong>Quy tắc bằng chứng R3</strong>${RG.icon("right")}
    </button>
    <div class="policy-context"><b class="mono">M20–M24</b><span>·</span>Tách biệt luồng ảnh Crew & Drone</div>
    <div class="rule-shortcuts">
      ${["1 lỗi · 1 GPS", "GPS ≤ 60 m", "Bổ sung M14"].map((name, i) =>
        `<button type="button" class="rule-shortcut" data-action="reporter-guide" data-value="${i}">${reporterRoadSample(i)}${name}</button>`
      ).join("")}
    </div>
    <small class="offline-note">${RG.icon("saved")}Có thể tra cứu khi mất mạng</small>
  </section>`;

  byId("workspace").innerHTML = `<div class="screen-stack">${RG.syncScreenHtml({
    online: !state.offline,
    tone: state.offline ? "warning" : pending ? "pending" : "success",
    emblemIcon: state.offline ? "offline" : pending ? "cloudUp" : "cloudDone",
    title: pending ? `${pending} ảnh chờ tải` : "Hàng đợi ảnh trống",
    noteText: state.offline
      ? "Các bản nháp phản ánh vẫn được giữ trên máy cho đến khi có mạng."
      : "Chỉ ảnh đã xác minh (M24 VERIFIED) mới được đính kèm vào M11 hoặc M14.",
    entries: [
      { icon: "inbox", title: "Phiên tải M20–M24", sub: "Ảnh đang tải hoặc chờ xác minh", action: "noop-queue", count: pending },
      { icon: "pencil", title: "Nháp phản ánh", sub: draftCount ? `Nháp #${state.draft.draftNum} · ${state.draft.photos.length} ảnh` : "Chưa có bản nháp dở", action: "nav-report", count: draftCount }
    ],
    referenceCardHtml: guideCard
  })}</div>`;
}

/* ---------- Screen: Account / Profile (1:1 Ho-so.png via RG.profileScreenHtml) ---------- */

function reporterCoverSvg() {
  return `<svg class="profile-cover" viewBox="0 0 360 106" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="rpt-sky" x2="0" y2="1"><stop stop-color="var(--sky)"/><stop offset="1" stop-color="var(--horizon)"/></linearGradient>
      <g id="rpt-tree"><path d="M-1 0v-9h2v9" fill="var(--pines)"/><path d="M0-26-5-15h2l-5 9H8l-5-9h2Z" fill="var(--pines)"/></g>
    </defs>
    <path fill="url(#rpt-sky)" d="M0 0h360v106H0z"/>
    <circle class="day-sky" cx="238" cy="35" r="21" fill="var(--sun)"/>
    <path class="night-sky" fill="var(--sun)" d="M239 14a21 21 0 1 0 19 30 22 22 0 0 1-19-30Z"/>
    <path d="M0 40 31 24l34 22 27-8 28 13 25-8 44 16 23-11 26 10 48-29 24 8 29-17 21 14v72H0Z" fill="var(--distant)"/>
    <path d="m0 33 34 9 63 24 29-12 23 4 16-6 38 12 25-3 39-9 35-9 36-12 22 3v72H0Z" fill="var(--ridge)"/>
    <path d="M0 52q44-11 105 4t124 10q55-13 131-17v57H0Z" fill="var(--field)"/>
    <path d="M0 68q75-9 132 12l55 8 85-2 88-16v36H0Z" fill="var(--bank)"/>
    <path d="M164 106q9-21 75-29c33-4 30-10-9-12 57 0 60 10 21 16q-26 6 23 25Z" fill="var(--asphalt)" stroke="var(--sun)" stroke-width="1.6"/>
    <path d="M217 106c-24-18 18-23 38-28 24-6 15-10-11-12" fill="none" stroke="#fff2cd" stroke-width="1.65" stroke-dasharray="11 6 6 5 4 3 3 3"/>
    <g><use href="#rpt-tree" transform="translate(13 79) scale(1.8)"/><use href="#rpt-tree" transform="translate(32 76) scale(1.3)"/><use href="#rpt-tree" transform="translate(322 76) scale(1.25)"/><use href="#rpt-tree" transform="translate(343 81) scale(2.05)"/></g>
  </svg>`;
}

function defaultReporterPortrait() {
  return `<svg class="crew-portrait" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="48" fill="#ffe0b9"/>
    <path d="M12 100q3-24 26-28h20q23 4 26 28" fill="#c94b16"/>
    <path d="M39 60h18v14l-9 8-9-8" fill="#e89b62"/>
    <path d="M22 44q2-24 26-24t26 24v20H22Z" fill="#362620"/>
    <path d="M29 38h38v13c0 12-10 20-19 20S29 63 29 51Z" fill="#ffbd80"/>
    <path fill="#362620" d="M28 38q4-15 20-15t20 15l-8-4-12 3-12-3Z"/>
    <path d="M39 50v2m18-2v2" stroke="#362620" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M43 60q5 4 10 0" stroke="#8b3d24" fill="none" stroke-linecap="round" stroke-width="2"/>
  </svg>`;
}

function portraitContent() {
  return previewPortrait ? `<img alt="Ảnh đại diện" src="${previewPortrait}">` : defaultReporterPortrait();
}

function renderAccount() {
  const u = state.profile;
  const suppCount = needSupplementReports().length;
  const inProg = state.reports.filter(r => !r.complete && !r.supplementRequest).length;
  const doneCount = state.reports.filter(r => r.complete).length;

  byId("account").innerHTML = RG.profileScreenHtml({
    coverSvg: reporterCoverSvg(),
    portraitHtml: portraitContent(),
    fullName: u.fullName,
    roleLabel: u.roleLabel,
    statusLabel: "Đang hoạt động",
    stats: [
      { icon: "alert", title: "Cần bổ sung", count: suppCount },
      { icon: "clock", title: "Đang xử lý", count: inProg },
      { icon: "checkCircle", title: "Hoàn tất", count: doneCount }
    ],
    username: u.username,
    email: u.email,
    phone: u.phone,
    phoneConfirmed: u.phoneNumberConfirmed,
    dark: document.documentElement.dataset.theme === "dark",
    syncLabel: state.pendingUploads.length ? `${state.pendingUploads.length} ảnh chờ tải` : "Hàng đợi trống",
    syncRoute: "uploads"
  });
}

/* ---------- Master Render ---------- */

function render() {
  disposeReporterMap();
  ["home", "report", "track", "account", "workspace"].forEach(id => {
    const el = byId(id);
    const isSub = ["detail", "supplement", "uploads", "map"].includes(state.screen);
    el.hidden = isSub ? id !== "workspace" : id !== state.screen;
  });
  updateTopbarAndDock();
  if (state.screen === "home") renderHome();
  else if (state.screen === "report") renderReportForm();
  else if (state.screen === "track") renderTrack();
  else if (state.screen === "account") renderAccount();
  else if (state.screen === "detail") renderReportDetail();
  else if (state.screen === "supplement") renderSupplement();
  else if (state.screen === "uploads") renderUploads();
  else if (state.screen === "map") renderReporterMap();
}

/* ---------- Reporter Guide Sheet ---------- */

function openReporterGuideSheet(tabIdx = 0) {
  const tabs = ["1 lỗi · 1 GPS", "Ảnh đầu ≤ 60 m", "Bổ sung M14"];
  const body = idx => {
    if (idx === 0) return `<p class="hint">Mỗi phản ánh (M11) đại diện đúng 1 lỗi thực tế với 1 điểm GPS tại evidence[0]. Bấm <strong>Thêm lỗi phản ánh</strong> để tạo báo cáo mới cho lỗi khác; hệ thống không tự gộp hay tách theo GPS.</p>`;
    if (idx === 1) return `<p class="hint">Ảnh đầu tiên bắt buộc có locationSource = CAPTURE và accuracyMeters từ 0 đến 60 m. Ảnh phụ giúp bổ sung góc nhìn nhưng không cứu được ảnh đầu thiếu GPS.</p>`;
    return `<p class="hint">Khi có yêu cầu bổ sung (M13), gửi ảnh mới vào cùng reportId qua M14 kèm If-Match từ M12. Giữ nguyên ảnh gốc và ảnh bổ sung. Nếu 412 thì tải lại ETag; nếu 409 (sau W08) thì dừng gửi.</p>`;
  };
  openSheet("Quy tắc bằng chứng R3", `<div class="policy-sheet">
    <div class="rule-tabs" role="group">
      ${tabs.map((lbl, i) => `<button type="button" class="rule-tab" data-action="guide-tab" data-value="${i}" aria-pressed="${i === tabIdx}">${lbl}</button>`).join("")}
    </div>
    <div id="rpt-guide-body">${body(tabIdx)}</div>
  </div>`);
}

/* ---------- Event Delegation ---------- */

document.addEventListener("click", e => {
  const btn = e.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  const act = btn.dataset.action;
  const val = btn.dataset.value;

  if (act === "close-sheet") { closeSheet(); return; }

  if (act === "screen-picker") {
    openSheet("Màn hình Reporter", RG.screenPickerHtml({
      countText: "12 mục minh họa · Tải lại để bắt đầu lại.",
      groups: [
        ["Tổng quan", [
          ["Trang chủ", "jump-screen", "home"],
          ["Gửi phản ánh", "jump-screen", "report"],
          ["Phản ánh", "jump-screen", "track"],
          ["Thông báo", "notices", ""]
        ]],
        ["Theo dõi & M14", [
          ["Cần bổ sung", "open-supplement-list", ""],
          ["Bản đồ GPS", "open-rpt-map", ""],
          ["Chi tiết RPT-019", "jump-detail", "rpt-019-uuid"],
          ["Bổ sung RPT-017", "jump-supplement", "rpt-017-uuid"],
          ["Đánh giá RPT-015", "jump-detail", "rpt-015-uuid"]
        ]],
        ["Thiết bị", [
          ["Hàng đợi ảnh", "jump-uploads", ""],
          ["Quy tắc R3", "reporter-guide", "0"],
          ["Tài khoản", "jump-screen", "account"],
          ["Sửa hồ sơ", "edit-profile", ""]
        ]]
      ]
    }), btn);
    return;
  }

  if (act === "open-scenarios") {
    const isLarge = document.documentElement.dataset.fontScale === "150";
    openSheet("Dữ liệu minh họa", RG.scenariosSheetHtml({
      scenarios: [
        ["ready", "Danh sách đầy đủ"],
        ["loading", "Đang tải lần đầu"],
        ["empty", "Danh sách trống"],
        ["error", "Lỗi tải danh sách"],
        ["forbidden", "Phiên đổi / Lỗi 403"]
      ],
      currentScenario: state.scenario, isLarge, offline: state.offline
    }), btn);
    return;
  }

  if (act === "notices") {
    openSheet("Thông báo", `
      ${RG.note("warning", "alert", "<strong>RPT-017 · Yêu cầu bổ sung</strong><br>Cần thêm 1 ảnh góc rộng có GPS (≤ 60 m) trước khi điều phối.")}
      ${RG.note("success", "check", "<strong>RPT-015 · Đã hoàn tất</strong><br>Bạn có thể mở chi tiết để đánh giá 1–5 sao.")}`, btn);
    return;
  }

  if (act === "nav") {
    if (sheet.open) closeSheet();
    if (val === "uploads") { state.prevTab = state.screen; state.screen = "uploads"; window.scrollTo(0, 0); render(); return; }
    state.screen = val; state.prevTab = val; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "nav-report") { state.screen = "report"; state.prevTab = "report"; window.scrollTo(0, 0); render(); return; }
  if (act === "back") {
    if (state.screen === "supplement") { state.screen = "detail"; render(); return; }
    state.screen = state.prevTab; render();
    requestAnimationFrame(() => window.scrollTo(0, state.prevScrollY));
    return;
  }

  if (act === "jump-screen") { closeSheet(); state.screen = val; state.prevTab = val; window.scrollTo(0, 0); render(); return; }
  if (act === "jump-detail") { closeSheet(); state.prevTab = "track"; state.reportId = val; state.screen = "detail"; window.scrollTo(0, 0); render(); return; }
  if (act === "jump-supplement") { closeSheet(); state.prevTab = "track"; state.reportId = val; state.screen = "supplement"; window.scrollTo(0, 0); render(); return; }
  if (act === "jump-uploads") { closeSheet(); state.prevTab = "account"; state.screen = "uploads"; window.scrollTo(0, 0); render(); return; }
  if (act === "jump-track-active") { state.screen = "track"; state.prevTab = "track"; state.filters.group = "active"; render(); return; }
  if (act === "jump-track-done") { state.screen = "track"; state.prevTab = "track"; state.filters.group = "done"; render(); return; }

  /* Supplement list sheet (exact RG.receivingListHtml) */
  if (act === "open-supplement-list") {
    const list = needSupplementReports();
    openSheet("Phản ánh cần bổ sung", RG.receivingListHtml({
      hintText: "Bổ sung ảnh trực tiếp vào cùng reportId (M14), không tạo báo cáo mới.",
      offline: state.offline,
      emptyText: "Hiện không có phản ánh nào cần bổ sung.",
      emptyAction: `<button type="button" class="secondary-button" data-action="jump-screen" data-value="track">Xem danh sách Phản ánh</button>`,
      items: list.map(r => ({
        action: "jump-supplement", value: r.id, code: r.code,
        badgeHtml: RG.badge("warning", "alert", "Cần bổ sung"),
        title: r.title, place: r.locationLabel,
        meta: `Yêu cầu lúc ${fmtTimed(r.supplementRequest.requestedAt)}`
      }))
    }), btn);
    return;
  }

  /* Filter sheet (exact RG.filterFormHtml) */
  if (act === "open-filters") {
    openSheet("Bộ lọc", RG.filterFormHtml([
      { name: "status", label: "Trạng thái", value: state.filters.status, options: [["all", "Tất cả trạng thái"], ["NEEDS_SUPPLEMENT", "Cần bổ sung"], ["IN_PROGRESS", "Đang xử lý"], ["RECEIVED", "Đã tiếp nhận"], ["COMPLETED", "Đã hoàn tất"]] },
      { name: "progress", label: "Tiến độ (M13)", value: state.filters.progress, options: [["all", "Tất cả tiến độ"], ["supplement", "Có yêu cầu bổ sung"], ["complete", "Đã hoàn tất (complete)"]] }
    ]), btn);
    byId("filter-form")?.addEventListener("submit", ev => {
      ev.preventDefault();
      state.filters.status = ev.target.elements.status.value;
      state.filters.progress = ev.target.elements.progress.value;
      closeSheet(); render(); showToast("Đã áp dụng bộ lọc.");
    });
    return;
  }
  if (act === "clear-filters") { state.filters = { group: "active", status: "all", progress: "all", search: "" }; if (sheet.open) closeSheet(); render(); return; }
  if (act === "segment") { state.filters.group = val; render(); return; }
  if (act === "refresh-track") { showToast("Đã làm mới danh sách phản ánh."); render(); return; }
  if (act === "reset-scenario") { state.scenario = "ready"; render(); return; }
  if (act === "set-scenario") { closeSheet(); state.scenario = val; state.screen = "track"; state.prevTab = "track"; render(); return; }

  /* Open detail / supplement */
  if (act === "open-detail") {
    if (sheet.open) closeSheet();
    state.prevTab = state.screen === "home" ? "home" : "track";
    state.prevScrollY = window.scrollY;
    state.reportId = val;
    state.tempStar = 0; state.tempFeedback = "";
    state.screen = "detail";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "open-supplement") { state.screen = "supplement"; window.scrollTo(0, 0); render(); return; }
  if (act === "open-rpt-map") {
    if (sheet.open) closeSheet();
    state.prevTab = state.screen === "detail" ? "track" : (["home", "track", "report", "account"].includes(state.screen) ? state.screen : "track");
    state.mapFocusReportId = val || null;
    state.screen = "map";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "select-rpt-pin") { state.mapFocusReportId = val; renderReporterMap(); return; }
  if (act === "fit-all-rpt-pins") { state.mapFocusReportId = null; renderReporterMap(); return; }

  if (act === "recenter-draft-gps") {
    const gps = draftGpsState(state.draft.gpsMode);
    mountUserLocationMap("draft-location-map", gps.location, gps.accuracyMeters, true);
    showToast(gps.location ? "Đã cập nhật và căn giữa vị trí GPS hiện tại." : "Chưa có tín hiệu GPS.");
    return;
  }

  /* Report capture & submit (M11 + M20-M24) */
  if (act === "capture-first") {
    const mode = state.draft.gpsMode;
    const acc = mode === "ok" ? 18 : mode === "weak" ? 75 : null;
    const photo = {
      id: `f-new-${Date.now()}`,
      src: PHOTO_SAMPLES[0].src,
      locationSource: acc != null ? "CAPTURE" : "UNKNOWN",
      accuracyMeters: acc,
      verified: true,
      note: acc != null ? `Ảnh đầu · GPS ${acc} m` : "Ảnh đầu · Thiếu GPS"
    };
    if (state.draft.photos.length) state.draft.photos[0] = photo;
    else state.draft.photos.push(photo);
    state.draft.error = null;
    render();
    return;
  }
  if (act === "add-extra-photo") {
    const sample = PHOTO_SAMPLES[(state.draft.photos.length) % PHOTO_SAMPLES.length];
    state.draft.photos.push({
      id: `f-sub-${Date.now()}`,
      src: sample.src,
      locationSource: "UNKNOWN",
      accuracyMeters: null,
      verified: true,
      note: "Ảnh phụ bổ sung góc nhìn"
    });
    showToast("Đã thêm ảnh phụ vào cùng phản ánh.");
    render();
    return;
  }
  if (act === "remove-draft-photo") {
    state.draft.photos.splice(Number(val), 1);
    render();
    return;
  }
  if (act === "new-defect-report") {
    state.draftCounter += 1;
    state.draft = newDraft(state.draftCounter);
    showToast(`Đã tạo Nháp #${state.draftCounter} độc lập cho lỗi khác.`);
    render();
    return;
  }
  if (act === "sim-m11-409") {
    state.draft.error = "409 idempotency_key_reused: Đang đối soát lần gửi cũ. Không tự sinh khóa gửi mới để tránh tạo Report trùng.";
    render();
    return;
  }
  if (act === "submit-report") {
    if (state.offline) {
      state.pendingUploads.push({ code: `Nháp #${state.draft.draftNum}`, count: state.draft.photos.length });
      showToast("Đã lưu nháp phản ánh trên thiết bị · Chờ kết nối.");
      render();
      return;
    }
    state.draft.uploading = true;
    state.draft.uploadPercent = 60;
    render();
    setTimeout(() => {
      state.draft.uploadPercent = 100;
      const code = `RPT-0${state.nextReportSeq++}`;
      const newRep = {
        id: `rpt-${Date.now()}-uuid`,
        code,
        title: state.draft.description.trim().slice(0, 64),
        description: state.draft.description.trim(),
        locationLabel: "Vị trí GPS hiện trường",
        location: draftGpsState(state.draft.gpsMode).location || [106.567546, 10.739963],
        createdAt: Date.now(),
        dueAt: null,
        version: "1",
        etag: `"v1-${code}"`,
        routingStatus: "RECEIVED",
        dispatched: false,
        supplementRequest: null,
        completed: 0, total: 0, complete: false,
        items: [],
        evidence: [...state.draft.photos],
        supplements: [],
        rating: null, feedbackNote: ""
      };
      state.reports.unshift(newRep);
      state.draftCounter += 1;
      state.draft = newDraft(state.draftCounter);
      state.reportId = newRep.id;
      state.prevTab = "track";
      state.screen = "detail";
      showToast(`Đã gửi phản ánh ${code} (M11 · HTTP 201).`);
      render();
    }, 550);
    return;
  }

  /* Supplement M14 actions */
  if (act === "add-supp-photo") {
    state.suppDraft.photos.push({
      id: `f-supp-${Date.now()}`,
      src: PHOTO_SAMPLES[2].src,
      locationSource: "CAPTURE",
      accuracyMeters: 16,
      verified: true,
      note: "Ảnh bổ sung · GPS 16 m"
    });
    state.suppDraft.error = null;
    render();
    return;
  }
  if (act === "remove-supp-photo") { state.suppDraft.photos.splice(Number(val), 1); render(); return; }
  if (act === "sim-m14-412") {
    state.suppDraft.error = "412 concurrency_conflict: Phiên bản báo cáo đã thay đổi. Đã giữ bản nháp và nạp lại ETag mới từ M12/M13.";
    showToast("412 · Đã giữ nháp và làm mới ETag.");
    render();
    return;
  }
  if (act === "sim-m14-409") {
    state.suppDraft.conflict = true;
    state.suppDraft.error = "409 reference_scope_conflict: Supervisor đã điều phối điểm (W08). Dừng gửi bổ sung và tải lại trạng thái mới nhất.";
    showToast("409 · Điểm đã điều phối (W08).");
    render();
    return;
  }
  if (act === "submit-supplement") {
    const r = reportById(state.reportId);
    r.supplements.push(...state.suppDraft.photos);
    r.supplementRequest = null;
    r.routingStatus = "IN_PROGRESS";
    r.items = [{ publicRef: "Mục #1 · Ổ gà mặt đường", status: "Đã nhận bổ sung · Chờ đánh giá lại" }];
    state.suppDraft = { description: "", photos: [], gpsMode: "ok", error: null, conflict: null };
    state.screen = "detail";
    showToast(`Đã bổ sung vào ${r.code} (M14 · HTTP 200). Giữ nguyên ảnh gốc & ảnh mới.`);
    render();
    return;
  }

  /* Photo viewer & Rating */
  if (act === "view-photo") {
    openSheet("Xem ảnh bằng chứng", `<img class="pm-photo" src="${btn.dataset.src}" alt="Ảnh bằng chứng"><p class="hint">${RG.esc(btn.dataset.note)}</p><button type="button" class="primary" data-action="close-sheet">Đóng</button>`, btn);
    return;
  }
  if (act === "pick-star") { state.tempStar = Number(val); render(); return; }
  if (act === "submit-rating") {
    const r = reportById(state.reportId);
    r.rating = state.tempStar;
    r.feedbackNote = (byId("feedback-note")?.value || "").trim();
    showToast(`Cảm ơn bạn đã đánh giá ${r.rating}/5 sao.`);
    render();
    return;
  }

  /* Guide, Sync Demo & Profile */
  if (act === "reporter-guide") { openReporterGuideSheet(Number(val) || 0); return; }
  if (act === "guide-tab") { openReporterGuideSheet(Number(val) || 0); return; }
  if (act === "sync-demo") {
    openSheet("Thử trạng thái đồng bộ", `
      <p class="hint">Chỉ thay đổi bản mẫu trên máy.</p>
      <button type="button" class="choice-option" data-action="toggle-offline">
        <span class="grow"><strong>${state.offline ? "Bật lại kết nối mạng" : "Thử mất mạng"}</strong><br><small>${state.offline ? "Đang ngoại tuyến" : "Đang có mạng"}</small></span>
        ${RG.icon(state.offline ? "wifi" : "offline")}
      </button>`, btn);
    return;
  }
  if (act === "profile-bucket") {
    const idx = Number(val);
    const lists = [
      ["Cần bổ sung", needSupplementReports()],
      ["Đang xử lý", state.reports.filter(r => !r.complete && !r.supplementRequest)],
      ["Hoàn tất", state.reports.filter(r => r.complete)]
    ];
    const [title, rows] = lists[idx] || ["Phản ánh", []];
    openSheet(title, rows.length ? reportListHtml(rows) : `<p class="hint">Không có phản ánh trong mục này.</p>`, btn);
    return;
  }
  if (act === "profile-phone" || act === "edit-profile") {
    const u = state.profile;
    openSheet("Sửa hồ sơ", `<form id="edit-rpt-form" class="account-form" novalidate>
      <div class="edit-identity"><div class="edit-portrait">${portraitContent()}</div><div><b>${RG.esc(u.username)}</b><small>${RG.esc(u.email)}</small></div></div>
      <label>Tên hiển thị<input name="displayName" required maxlength="200" autocomplete="off" value="${RG.esc(u.fullName)}"></label>
      <label>Số điện thoại<input name="phoneNumber" type="tel" autocomplete="off" placeholder="Thêm số điện thoại" value="${RG.esc(u.phone || "")}"></label>
      <small id="prof-err" class="field-warning" role="alert" hidden></small>
      <p class="hint">${state.offline ? "Bạn đang ngoại tuyến. Kết nối mạng để sửa thông tin." : "Thay đổi chỉ giữ đến khi tải lại bản mẫu."}</p>
      <div class="pair"><button type="button" data-action="close-sheet">Hủy</button><button type="submit" class="primary" disabled>Lưu thay đổi</button></div>
    </form>`, btn);
    const form = byId("edit-rpt-form"), nameIn = form.elements.displayName, phoneIn = form.elements.phoneNumber;
    const errEl = byId("prof-err"), subBtn = form.querySelector("button[type=submit]");
    const validate = () => {
      const n = nameIn.value.trim(), p = phoneIn.value.trim();
      const bad = p !== (u.phone || "") && p !== "" && !/^\+?[0-9\s]{7,15}$/.test(p);
      errEl.textContent = !n ? "Nhập tên hiển thị." : bad ? "Nhập từ 7 đến 15 chữ số." : "";
      errEl.hidden = !errEl.textContent;
      subBtn.disabled = state.offline || !errEl.hidden || (n === u.fullName && p === (u.phone || ""));
    };
    form.addEventListener("input", validate);
    if (state.offline) { nameIn.disabled = true; phoneIn.disabled = true; }
    else if (act === "profile-phone") phoneIn.focus();
    form.addEventListener("submit", ev => {
      ev.preventDefault(); validate(); if (subBtn.disabled) return;
      u.fullName = nameIn.value.trim().replace(/\s+/g, " ");
      u.shortName = u.fullName.split(/\s+/).at(-1) || u.fullName;
      if (phoneIn.value.trim() !== (u.phone || "")) { u.phone = phoneIn.value.trim() || null; u.phoneNumberConfirmed = false; }
      closeSheet(); showToast("Đã cập nhật hồ sơ mẫu."); render();
    });
    return;
  }
  if (act === "portrait") {
    openSheet("Ảnh đại diện", `<div class="portrait-editor">
      <div class="portrait-large">${portraitContent()}</div>
      <p class="hint">Ảnh chỉ hiển thị trong bản mẫu đến khi tải lại trang.</p>
      <input id="portrait-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
      <button type="button" class="primary" data-action="portrait-pick">${RG.icon("portrait")}Chọn ảnh từ máy</button>
      ${previewPortrait ? `<button type="button" class="plain" data-action="portrait-clear">Gỡ ảnh đại diện</button>` : ""}
      <small>JPG, PNG hoặc WebP</small>
    </div>`, btn);
    byId("portrait-file").onchange = async ev => {
      const file = ev.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { previewPortrait = reader.result; closeSheet(); showToast("Đã đổi ảnh đại diện mẫu."); render(); };
      reader.readAsDataURL(file);
    };
    return;
  }
  if (act === "portrait-pick") { byId("portrait-file")?.click(); return; }
  if (act === "portrait-clear") { previewPortrait = ""; closeSheet(); showToast("Đã gỡ ảnh đại diện."); render(); return; }

  /* Theme, font, offline, reset */
  if (act === "toggle-theme-switch") {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
    byId("theme-color")?.setAttribute("content", next === "dark" ? "#0e0c0d" : "#efece6");
    try { localStorage.setItem("roadguard.reporter.theme", next); } catch { /* ignore */ }
    if (sheet.open && sheetTitle.textContent === "Màn hình Reporter") closeSheet();
    render();
    return;
  }
  if (act === "set-font") {
    if (val === "150") document.documentElement.dataset.fontScale = "150";
    else delete document.documentElement.dataset.fontScale;
    try { localStorage.setItem("roadguard.reporter.fontScale", val); } catch { /* ignore */ }
    if (sheet.open) closeSheet();
    render();
    return;
  }
  if (act === "toggle-offline") {
    state.offline = !state.offline;
    if (sheet.open) closeSheet();
    showToast(state.offline ? "Đã bật chế độ mất mạng mẫu." : "Đã khôi phục kết nối mạng mẫu.");
    render();
    return;
  }
  if (act === "reset-all") {
    state.reports = createInitialReports();
    state.draft = newDraft(1); state.draftCounter = 1;
    state.suppDraft = { description: "", photos: [], gpsMode: "ok", error: null, conflict: null };
    state.pendingUploads = [];
    state.offline = false; state.scenario = "ready";
    state.filters = { group: "active", status: "all", progress: "all", search: "" };
    state.screen = "home"; state.prevTab = "home";
    closeSheet(); showToast("Đã đặt lại toàn bộ dữ liệu mẫu Reporter."); render();
  }
});

document.addEventListener("input", e => {
  if (e.target.id === "track-search") {
    state.filters.search = e.target.value;
    render();
    const el = byId("track-search");
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  } else if (e.target.id === "report-desc") {
    state.draft.description = e.target.value;
    const btn = document.querySelector("[data-action='submit-report']");
    const first = state.draft.photos[0];
    const gpsOk = first && first.locationSource === "CAPTURE" && first.accuracyMeters != null && first.accuracyMeters <= 60;
    if (btn) btn.disabled = !(gpsOk && state.draft.description.trim().length >= 10);
  } else if (e.target.id === "supp-desc") {
    state.suppDraft.description = e.target.value;
  } else if (e.target.id === "feedback-note") {
    state.tempFeedback = e.target.value;
  }
});

sheet.addEventListener("click", e => { if (e.target === sheet) closeSheet(); });

RG.hydrateIcons();
render();
