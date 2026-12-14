"use strict";

/* Interactive 390px Drone Operator preview controller.
   Inherits Crew 1b35a5a visual system; strictly implements Drone B3/B4 workflows (M15-M19, M25-M29, M32). */

const byId = id => document.getElementById(id);
const sheet = byId("sheet");
const sheetTitle = byId("sheet-title");
const sheetContent = byId("sheet-content");
const toastEl = byId("toast");
const announcer = byId("announcer");

let toastTimer = null;
let lastFocusEl = null;

const state = {
  missions: createInitialMissions(),
  profile: { ...DRONE_PROFILE },
  screen: "home",            // home | missions | sync | profile | mission | leg | map
  prevTab: "home",
  prevScrollY: 0,
  missionId: "m-021-uuid",
  legId: "leg-021-3",
  scope: { kind: "date", day: TODAY },
  weekStart: weekStartOf(TODAY),
  filters: { group: "active", status: "all", coverage: "all", search: "" },
  scenario: "ready",         // ready | loading | empty | error | forbidden
  offline: false,
  simulateWebGLError: false,
  selectedDroneByMission: {},
  pendingUploadByLeg: {},    // legId -> { clip, stage, percent, replacesClipId, idempotencyKey, error }
  busy: false
};
window.droneState = state;

function announce(msg) {
  announcer.textContent = "";
  requestAnimationFrame(() => { announcer.textContent = msg; });
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2800);
  announce(msg);
}

function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function chip(statusObj) {
  return `<span class="chip ${statusObj.tone}">${icon(statusObj.icon)}<span>${esc(statusObj.title)}</span></span>`;
}

function missionById(id) {
  return state.missions.find(m => m.missionId === id) || state.missions[0];
}

function legById(mission, legId) {
  return mission.legs.find(l => l.legId === legId) || mission.legs[0];
}

function waitingMissions() {
  return state.missions.filter(m => m.state === "ASSIGNED" || m.state === "REASSIGNED");
}

function gapMissions() {
  return state.missions.filter(m => m.state === "COVERAGE_GAP" || m.legs.some(l => l.state === "NEEDS_SUPPLEMENT"));
}

function activeMissions() {
  return state.missions.filter(m => MISSION_STATUS[m.state]?.group === "active");
}

function queueItems() {
  const items = [];
  for (const m of state.missions) {
    for (const l of m.legs) {
      const up = state.pendingUploadByLeg[l.legId];
      if (up || l.state === "CHECKING" || l.state === "LOCAL_DRAFT" || l.state === "UNKNOWN_OUTCOME") {
        items.push({ mission: m, leg: l, upload: up || null });
      }
    }
  }
  return items;
}

/* ---------- Header & Navigation ---------- */

function hydrateIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach(el => {
    const name = el.getAttribute("data-icon");
    if (!name) return;
    const badge = el.querySelector("b");
    el.innerHTML = icon(name);
    if (badge) el.appendChild(badge);
  });
}

function updateTopbarAndDock() {
  const backBtn = byId("back-btn");
  const noticesBtn = byId("notices-btn");
  const titleEl = byId("page-title");
  const subEl = byId("subhead");
  const dock = byId("dock");
  const offlineBanner = byId("offline-banner");

  const isSub = state.screen === "mission" || state.screen === "leg" || state.screen === "map";
  backBtn.hidden = !isSub;
  noticesBtn.hidden = isSub;
  dock.hidden = state.screen === "map";
  document.body.dataset.screen = state.screen === "map" ? "task-map" : state.screen;

  const dateLine = `${WEEKDAYS[weekdayIdx(TODAY)]}, ${shortDate(TODAY)} · Bản mẫu Drone`;
  if (state.screen === "home") {
    titleEl.textContent = `Chào ${state.profile.shortName}!`;
    subEl.textContent = dateLine;
  } else if (state.screen === "missions") {
    titleEl.textContent = "Khảo sát Drone";
    subEl.textContent = dateLine;
  } else if (state.screen === "sync") {
    titleEl.textContent = "Đồng bộ clip";
    subEl.textContent = dateLine;
  } else if (state.screen === "profile") {
    titleEl.textContent = "Hồ sơ";
    subEl.textContent = state.profile.roleLabel;
  } else if (state.screen === "mission") {
    const m = missionById(state.missionId);
    titleEl.textContent = m.code;
    subEl.textContent = `${m.legs.length} chặng · ${m.lengthKm} km · Bản mẫu`;
  } else if (state.screen === "leg") {
    const m = missionById(state.missionId);
    const l = legById(m, state.legId);
    titleEl.textContent = "Chi tiết chặng";
    subEl.textContent = `${m.code} · Chặng ${l.order} · Dải ${l.stripId}`;
  } else if (state.screen === "map") {
    const m = missionById(state.missionId);
    titleEl.textContent = "Bản đồ tuyến bay";
    subEl.textContent = `${m.code} · ${m.routeLabel}`;
  }

  const activeTab = isSub ? state.prevTab : state.screen;
  dock.querySelectorAll("[data-action='nav']").forEach(btn => {
    if (btn.dataset.value === activeTab) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  const qCount = queueItems().length;
  const qBadge = byId("queue-count");
  if (qBadge) {
    qBadge.hidden = qCount === 0;
    qBadge.textContent = String(qCount);
  }

  if (state.offline) {
    offlineBanner.hidden = false;
    offlineBanner.innerHTML = `${icon("wifiOff")}<span>Đang mất mạng · Chỉ xem dữ liệu đã tải và lưu nháp clip trên máy</span>`;
  } else {
    offlineBanner.hidden = true;
  }
}

/* ---------- Drone Home Illustration (SVG, no Crew truck) ---------- */

function droneSceneSvg() {
  return `<div class="drone-scene" aria-hidden="true">
    <svg viewBox="0 0 210 116" fill="none">
      <circle cx="158" cy="28" r="18" fill="currentColor" opacity="0.10"/>
      <path d="M18 116 Q72 86 132 92 T210 74 L210 116 Z" fill="var(--ridge)" opacity="0.48"/>
      <path d="M40 116 L112 80 L210 80 L210 116 Z" fill="var(--bank)" opacity="0.32"/>
      <path d="M58 116 L124 85 L168 85 L128 116 Z" fill="var(--ink)" opacity="0.18"/>
      <line x1="94" y1="114" x2="145" y2="87" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 5" opacity="0.65"/>
      <g transform="translate(106 24)">
        <path d="M12 16 L30 22 L48 22 L66 16" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" opacity="0.72"/>
        <rect x="26" y="18" width="26" height="11" rx="5" fill="var(--accent)"/>
        <circle cx="39" cy="31" r="4.5" fill="var(--ink)" opacity="0.82"/>
        <ellipse cx="12" cy="14" rx="11" ry="2.5" fill="var(--ink)" opacity="0.52"/>
        <ellipse cx="66" cy="14" rx="11" ry="2.5" fill="var(--ink)" opacity="0.52"/>
        <path d="M34 36 L14 68 L64 68 L44 36 Z" fill="var(--accent)" opacity="0.16"/>
      </g>
    </svg>
  </div>`;
}

/* ---------- Mission Card Row ---------- */

function missionCardHtml(m) {
  const st = MISSION_STATUS[m.state] || MISSION_STATUS.ACCEPTED;
  const verifiedLegs = m.legs.filter(l => l.state === "VERIFIED").length;
  const gapCount = m.missingIntervals.length;
  const dueText = m.dueAt
    ? (m.dueDay < TODAY && st.group === "active"
      ? `<span class="late">${icon("clock")}<span>Trễ hạn · ${fmtTimed(m.dueAt)}</span></span>`
      : `<span>${icon("clock")}<span>Hạn ${m.dueDay === TODAY ? fmtTime.format(m.dueAt) : fmtTimed(m.dueAt)}</span></span>`)
    : `<span>${icon("calendar")}<span>Chưa có hạn</span></span>`;

  const assignedToday = vnDay(m.assignedAt) === TODAY
    ? `<div class="assigned-label">${icon("inbox")}<span>Mới giao hôm nay · ${fmtTime.format(m.assignedAt)}</span></div>`
    : "";

  const gapNote = gapCount > 0
    ? `<div class="leg-gap-note">${icon("alert")}<span>Cần bổ sung ${gapCount} khoảng thiếu độ phủ (${m.missingIntervals.map(iv => `${fmtKm(iv.fromM)}–${fmtKm(iv.toM)}`).join(", ")})</span></div>`
    : "";

  return `<button type="button" class="task-row panel" data-action="open-mission" data-value="${esc(m.missionId)}">
    <div class="task-visual" style="background:var(--surface-subtle);border-radius:15px;display:grid;place-items:center;color:var(--accent-ink)">
      ${icon("drone")}
      <i>${icon(gapCount > 0 ? "alert" : "map")}</i>
    </div>
    <div class="task-info grow">
      <div class="row-between">
        <span class="mono task-code">${esc(m.code)}</span>
        ${chip(st)}
      </div>
      <div class="task-title">${esc(m.title)}</div>
      <div class="task-location">${icon("pin")}<span>${esc(m.routeLabel)}</span></div>
      <div class="deadline">${icon("video")}<span>${verifiedLegs}/${m.legs.length} chặng đạt</span> · ${dueText}</div>
      ${assignedToday}
      ${gapNote}
    </div>
  </button>`;
}

/* ---------- Screen: Home ---------- */

function renderHome() {
  const todayMissions = state.missions.filter(m => m.dueDay === TODAY);
  const doneToday = todayMissions.filter(m => m.state === "COMPLETED").length;
  const totalToday = todayMissions.length;
  const waitingCount = waitingMissions().length;
  const gapCount = gapMissions().length;
  const noDueCount = state.missions.filter(m => m.dueDay === null && MISSION_STATUS[m.state]?.group === "active").length;

  const progressBlock = totalToday > 0
    ? `<div class="agenda-overview">
        <h2>Tiến độ hôm nay</h2>
        <div><b>${doneToday}/${totalToday}</b><span>chuyến đạt độ phủ</span></div>
        <progress value="${doneToday}" max="${totalToday}" aria-label="Tiến độ hôm nay ${doneToday} trên ${totalToday}"></progress>
      </div>`
    : `<div class="agenda-overview">
        <h2>Lịch bay hôm nay</h2>
        <div><span>Chưa có chuyến đến hạn</span></div>
      </div>`;

  const weekButtons = Array.from({ length: 7 }, (_, i) => {
    const d = state.weekStart + i;
    const hasDue = state.missions.some(m => m.dueDay === d && MISSION_STATUS[m.state]?.group !== "other");
    const pressed = state.scope.kind === "date" && state.scope.day === d;
    return `<button type="button" class="day${hasDue ? " has-due" : ""}" data-action="pick-day" data-value="${d}" aria-pressed="${pressed}">
      <small>${WEEKDAYS[i]}</small><b>${asDate(d).slice(0, 2)}</b>
    </button>`;
  }).join("");

  let scopedList = [];
  let heading = "Chuyến bay hôm nay";
  if (state.scope.kind === "date") {
    scopedList = state.missions.filter(m => m.dueDay === state.scope.day);
    heading = state.scope.day === TODAY ? "Chuyến bay hôm nay" : `Chuyến hạn ngày ${shortDate(state.scope.day)}`;
  } else if (state.scope.kind === "gap") {
    scopedList = gapMissions();
    heading = "Chuyến cần nộp bù độ phủ";
  } else if (state.scope.kind === "waiting") {
    scopedList = waitingMissions();
    heading = "Chuyến chờ tiếp nhận";
  } else if (state.scope.kind === "nodue") {
    scopedList = state.missions.filter(m => m.dueDay === null && MISSION_STATUS[m.state]?.group === "active");
    heading = "Chuyến chưa có hạn";
  }

  const firstGap = gapMissions()[0];
  const firstGapLeg = firstGap?.legs.find(l => l.state === "NEEDS_SUPPLEMENT");

  byId("home").innerHTML = `
    <section class="panel agenda" aria-label="Tổng quan chuyến bay">
      <div id="agenda-progress">
        ${progressBlock}
        ${droneSceneSvg()}
      </div>
      <div class="summary">
        <button type="button" class="stat" data-action="scope-gap" aria-pressed="${state.scope.kind === "gap"}">
          <b>${icon("alert")}<span>${gapCount}</span></b><span>Cần nộp bù</span>
        </button>
        <button type="button" class="stat" data-action="scope-waiting" aria-pressed="${state.scope.kind === "waiting"}">
          <b>${icon("inbox")}<span>${waitingCount}</span></b><span>Chờ nhận</span>
        </button>
        <button type="button" class="stat" data-action="scope-nodue" aria-pressed="${state.scope.kind === "nodue"}">
          <b>${icon("calendar")}<span>${noDueCount}</span></b><span>Chưa có hạn</span>
        </button>
      </div>
    </section>

    <section class="calendar panel" aria-labelledby="cal-title">
      <div class="section-top">
        <h2 id="cal-title">Tháng ${asDate(state.weekStart).slice(3)}</h2>
        <div class="week-actions">
          <button type="button" class="text-button" data-action="today">Hôm nay</button>
          <button type="button" class="icon-button" data-action="prev-week" aria-label="Tuần trước">${icon("left")}</button>
          <button type="button" class="icon-button" data-action="next-week" aria-label="Tuần sau">${icon("right")}</button>
        </div>
      </div>
      <div class="week" role="group" aria-label="Lịch theo hạn chuyến bay">${weekButtons}</div>
    </section>

    <div class="quick-links" style="margin-top:12px">
      <button type="button" class="quick-link primary" data-action="quick-receive">
        ${icon("inbox")}<span>Nhận chuyến</span>${waitingCount > 0 ? `<b id="waiting-count">${waitingCount}</b>` : ""}
      </button>
      <button type="button" class="quick-link" data-action="quick-supplement" ${firstGapLeg ? "" : "disabled"}>
        ${icon("upload")}<span>Nộp clip bù</span>
      </button>
    </div>

    <section class="home-tasks" style="margin-top:16px" aria-labelledby="home-list-title">
      <div class="section-top list-heading">
        <h2 id="home-list-title">${esc(heading)}</h2>
        <button type="button" class="text-button" data-action="all-missions">Xem tất cả</button>
      </div>
      <div class="results">
        ${scopedList.length
          ? scopedList.map(missionCardHtml).join("")
          : `<div class="panel" style="padding:18px;text-align:center"><p>Không có chuyến bay trong mục này.</p><p class="hint" style="margin-top:4px">Chọn ngày khác hoặc mở toàn bộ danh sách Khảo sát.</p></div>`}
      </div>
    </section>`;
}

/* ---------- Screen: Missions (M15) ---------- */

function filteredMissions() {
  const q = state.filters.search.trim().toLowerCase();
  return state.missions.filter(m => {
    const st = MISSION_STATUS[m.state] || MISSION_STATUS.ACCEPTED;
    if (st.group !== state.filters.group) return false;
    if (state.filters.status !== "all") {
      if (state.filters.status === "waiting" && m.state !== "ASSIGNED" && m.state !== "REASSIGNED") return false;
      if (state.filters.status === "gap" && m.state !== "COVERAGE_GAP") return false;
      if (state.filters.status === "accepted" && m.state !== "ACCEPTED" && m.state !== "CHECKING") return false;
    }
    if (state.filters.coverage === "missing" && m.missingIntervals.length === 0) return false;
    if (state.filters.coverage === "complete" && !m.complete) return false;
    if (q) {
      const hay = `${m.code} ${m.title} ${m.routeLabel} ${m.legs.map(l => l.stripId).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderMissions() {
  const waiting = waitingMissions();
  const inboxHtml = waiting.length && state.scenario === "ready"
    ? `<div id="task-inbox">
        <button type="button" class="intake" data-action="open-waiting-sheet">
          <span class="glyph" style="background:var(--accent-surface);color:var(--accent-ink);display:grid;place-items:center">${icon("inbox")}</span>
          <span class="grow" style="text-align:left"><b>${waiting.length} chuyến chờ nhận</b><br><small>Chọn Drone hợp lệ (M32) để xác nhận</small></span>
          ${icon("right")}
        </button>
      </div>`
    : "";

  const activeFilters = [];
  if (state.filters.status !== "all") activeFilters.push(`Trạng thái: ${state.filters.status}`);
  if (state.filters.coverage !== "all") activeFilters.push(`Độ phủ: ${state.filters.coverage === "missing" ? "Còn thiếu" : "Đạt đủ"}`);

  let bodyHtml = "";
  if (state.scenario === "loading") {
    bodyHtml = [1, 2, 3].map(() => `<div class="skeleton-card"><div class="skeleton-line short"></div><div class="skeleton-line tall"></div><div class="skeleton-line mid"></div></div>`).join("");
  } else if (state.scenario === "forbidden") {
    bodyHtml = `<div class="notice-box danger">${icon("lock")}<div><strong>Không có quyền truy cập danh sách chuyến bay (403)</strong><br>Tài khoản hoặc phiên làm việc đã thay đổi. Dữ liệu phiên cũ đã được xóa khỏi màn hình.</div></div>
      <button type="button" class="secondary-cta" data-action="reset-scenario" style="margin-top:12px">Khôi phục phiên Operator mẫu</button>`;
  } else if (state.scenario === "error") {
    bodyHtml = `<div class="notice-box danger">${icon("alert")}<div><strong>Không tải được danh sách chuyến bay (M15)</strong><br>Kết nối máy chủ bị gián đoạn. Không hiển thị nhầm là danh sách trống.</div></div>
      <button type="button" class="primary-cta" data-action="reset-scenario" style="margin-top:12px">Thử tải lại</button>`;
  } else if (state.scenario === "empty") {
    bodyHtml = `<div class="panel" style="padding:20px;text-align:center"><strong>Chưa có chuyến bay được giao</strong><p class="hint" style="margin-top:6px">Khi PM phân công tuyến khảo sát Drone mới, chuyến bay sẽ xuất hiện tại đây.</p></div>`;
  } else {
    const list = filteredMissions();
    if (!list.length) {
      bodyHtml = `<div class="panel" style="padding:20px;text-align:center"><strong>Không có chuyến bay khớp bộ lọc</strong><p class="hint" style="margin-top:6px">Thử xóa từ khóa hoặc đặt lại bộ lọc để xem toàn bộ chuyến.</p>
        <button type="button" class="secondary-cta" data-action="clear-filters" style="margin-top:12px">Xóa bộ lọc</button></div>`;
    } else {
      const gapList = list.filter(m => m.state === "COVERAGE_GAP" || m.legs.some(l => l.state === "NEEDS_SUPPLEMENT"));
      const restList = list.filter(m => !gapList.includes(m));
      const parts = [];
      if (gapList.length && state.filters.group === "active") {
        parts.push(`<div class="group-title">${icon("alert")}<strong>Cần nộp bù độ phủ</strong><span>${gapList.length}</span></div>`);
        parts.push(gapList.map(missionCardHtml).join(""));
      }
      if (restList.length) {
        if (gapList.length && state.filters.group === "active") {
          parts.push(`<div class="group-title">${icon("drone")}<strong>Chuyến bay khác</strong><span>${restList.length}</span></div>`);
        }
        parts.push(restList.map(missionCardHtml).join(""));
      }
      bodyHtml = parts.join("");
    }
  }

  byId("missions").innerHTML = `
    ${inboxHtml}
    <div class="search-controls">
      <label class="search-field">
        <span class="sr-only">Tìm mã chuyến, tuyến hoặc dải bay</span>
        ${icon("search")}
        <input id="mission-search" type="search" value="${esc(state.filters.search)}" placeholder="Tìm mã, tuyến hoặc dải bay" autocomplete="off" maxlength="100">
      </label>
      <button type="button" class="icon-button control" data-action="refresh-missions" aria-label="Tải lại danh sách">${icon("refresh")}</button>
      <button type="button" class="icon-button control" data-action="open-filters" aria-label="Bộ lọc">${icon("filter")}</button>
    </div>

    <div class="segments" role="group" aria-label="Nhóm chuyến bay">
      <button type="button" data-action="segment" data-value="active" aria-pressed="${state.filters.group === "active"}">Đang mở</button>
      <button type="button" data-action="segment" data-value="done" aria-pressed="${state.filters.group === "done"}">Đạt độ phủ</button>
      <button type="button" data-action="segment" data-value="other" aria-pressed="${state.filters.group === "other"}">Khác</button>
    </div>

    ${activeFilters.length ? `<div class="active-filters" style="margin-bottom:10px">${activeFilters.map(f => `<span class="chip info">${esc(f)}</span>`).join("")}<button type="button" class="text-button" data-action="clear-filters">Đặt lại</button></div>` : ""}

    <div class="results">${bodyHtml}</div>`;
}

/* ---------- Screen: Mission Detail (M16, M32, M17) ---------- */

function renderMissionDetail() {
  const m = missionById(state.missionId);
  const st = MISSION_STATUS[m.state] || MISSION_STATUS.ACCEPTED;
  const verifiedCount = m.legs.filter(l => l.state === "VERIFIED").length;
  const canRespond = m.state === "ASSIGNED" || m.state === "REASSIGNED";
  const selectedDroneId = state.selectedDroneByMission[m.missionId] || m.droneId || "";
  const selectedDrone = ELIGIBLE_DRONES.find(d => d.droneId === selectedDroneId);

  let responseCard = "";
  if (canRespond) {
    const offlineLock = state.offline
      ? `<div class="notice-box warn">${icon("wifiOff")}<span>Cần kết nối mạng để nhận hoặc từ chối chuyến bay (M17 không chạy ngoại tuyến).</span></div>`
      : "";
    const reassignedNote = m.reassigned
      ? `<div class="notice-box info">${icon("info")}<span>Chuyến bay được chuyển giao lại. Tài khoản này chỉ có quyền xác nhận nhận chuyến.</span></div>`
      : "";

    responseCard = `<section class="panel stack-gap" style="padding:16px">
      <div class="row-between">
        <h2>Phản hồi chuyến bay (M17)</h2>
        ${chip(st)}
      </div>
      ${reassignedNote}
      ${offlineLock}
      <div>
        <span class="field-label">Thiết bị Drone hợp lệ (M32)</span>
        <button type="button" class="select-trigger" data-action="pick-drone" ${state.offline ? "disabled" : ""}>
          <span>${selectedDrone ? esc(selectedDrone.displayName) : "Chọn Drone từ danh sách hợp lệ"}</span>
          ${icon("chevronDown")}
        </button>
      </div>
      <div class="${m.reassigned ? "" : "pair"}">
        ${m.reassigned ? "" : `<button type="button" class="danger-cta" data-action="open-decline" ${state.offline ? "disabled" : ""}>Từ chối</button>`}
        <button type="button" class="primary-cta" data-action="accept-mission" ${state.offline || !selectedDrone ? "disabled" : ""}>Nhận chuyến</button>
      </div>
      ${!selectedDrone && !state.offline ? `<p class="hint">Chọn một thiết bị Drone hợp lệ trước khi bấm Nhận chuyến.</p>` : ""}
    </section>`;
  }

  const gapSummary = m.missingIntervals.length
    ? `<div class="notice-box danger">${icon("alert")}<div><strong>Thiếu độ phủ theo M19</strong><br>${m.missingIntervals.map(iv => `Dải ${esc(iv.stripId)}: ${fmtKm(iv.fromM)} – ${fmtKm(iv.toM)}`).join("<br>")}</div></div>`
    : (m.complete ? `<div class="notice-box success">${icon("check")}<span>Độ phủ toàn tuyến đạt yêu cầu (complete = true).</span></div>` : "");

  const declineInfo = m.state === "DECLINED" && m.declineReason
    ? `<div class="notice-box warn">${icon("info")}<div><strong>Lý do đã từ chối</strong><br>${esc(m.declineReason)}</div></div>`
    : "";

  const legsHtml = m.legs.map(leg => {
    const lst = LEG_STATUS[leg.state] || LEG_STATUS.PENDING;
    const legGaps = m.missingIntervals.filter(iv => iv.legId === leg.legId);
    return `<button type="button" class="leg-card" data-action="open-leg" data-value="${esc(leg.legId)}" ${canRespond ? "disabled" : ""}>
      <div class="leg-card-top">
        <div>
          <div class="leg-card-title">Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</div>
          <div class="leg-card-sub">Dải ${esc(leg.stripId)} · ${leg.clip ? esc(leg.clip.fileName) : "Chưa có clip"}</div>
        </div>
        ${chip(lst)}
      </div>
      ${leg.reason ? `<div class="leg-gap-note">${icon("alert")}<span>${esc(leg.reason)}</span></div>` : ""}
      ${!leg.reason && legGaps.length ? `<div class="leg-gap-note">${icon("alert")}<span>Thiếu đoạn ${legGaps.map(g => `${fmtKm(g.fromM)} – ${fmtKm(g.toM)}`).join(", ")}</span></div>` : ""}
    </button>`;
  }).join("");

  byId("workspace").innerHTML = `<div class="stack-gap">
    <section class="panel stack-gap" style="padding:16px">
      <div class="row-between">
        <span class="mono task-code">${esc(m.code)}</span>
        ${chip(st)}
      </div>
      <h2 style="font-size:var(--type-sheet);line-height:1.25">${esc(m.title)}</h2>
      <p class="hint">${esc(m.routeLabel)} · Chỉ dẫn tới tuyến được giao</p>
      <div class="map-mini-wrap">
        <div id="drone-map-mini" class="map-canvas" aria-label="Bản đồ tuyến ${esc(m.code)}"></div>
        <span class="map-mini-pill">${icon("pin")}<span>${m.legs.length} chặng · ${m.lengthKm} km</span></span>
        <button type="button" class="map-expand-btn" data-action="open-full-map" aria-label="Mở rộng bản đồ">${icon("expand")}<span>Bản đồ</span></button>
      </div>
      <div class="map-legend-drone">
        <span><i class="legend-ok"></i>Đạt</span>
        <span><i class="legend-pending"></i>Cần xử lý</span>
        <span><i class="legend-gap"></i>Thiếu độ phủ</span>
      </div>
      ${gapSummary}
      ${declineInfo}
      <div class="task-facts">
        <div class="line"><span>Thiết bị bay</span><strong>${esc(m.droneName || "Chưa chọn")}</strong></div>
        <div class="line"><span>Thời gian giao</span><strong>${fmtTimed(m.assignedAt)}</strong></div>
        <div class="line"><span>Hạn hoàn thành</span><strong>${m.dueAt ? fmtTimed(m.dueAt) : "Chưa có hạn"}</strong></div>
        <div class="line"><span>Tiến độ chặng</span><strong>${verifiedCount}/${m.legs.length} chặng đạt</strong></div>
      </div>
    </section>

    ${responseCard}

    <section aria-labelledby="legs-heading">
      <div class="row-between" style="margin-bottom:8px">
        <h2 id="legs-heading">Các chặng trên tuyến (${m.legs.length})</h2>
        ${!canRespond && m.state !== "DECLINED" ? `<button type="button" class="text-button" data-action="refresh-coverage">Đọc lại M19</button>` : ""}
      </div>
      ${canRespond ? `<p class="hint" style="margin-bottom:8px">Nhận chuyến bay trước để mở chi tiết và nộp clip từng chặng.</p>` : ""}
      <div class="leg-list">${legsHtml}</div>
    </section>
  </div>`;

  mountDroneMap("drone-map-mini", m, null, false);
}

/* ---------- Screen: Leg Detail & Replace Clip (DESIGN 1C · M16, M18, M19, M25-M29) ---------- */

function renderLegDetail() {
  const m = missionById(state.missionId);
  const leg = legById(m, state.legId);
  const lst = LEG_STATUS[leg.state] || LEG_STATUS.PENDING;
  const gaps = m.missingIntervals.filter(iv => iv.legId === leg.legId);
  const up = state.pendingUploadByLeg[leg.legId];

  const isLockedVerified = leg.state === "VERIFIED" || m.state === "COMPLETED";
  const isChecking = leg.state === "CHECKING";
  const isUnknown = leg.state === "UNKNOWN_OUTCOME";

  let clipStatusLine = "Chưa có clip cho chặng này";
  if (leg.clip) {
    if (leg.state === "VERIFIED") clipStatusLine = "Đã xác minh · Đạt độ phủ";
    else if (leg.state === "NEEDS_SUPPLEMENT") clipStatusLine = "Đã tải · Thiếu độ phủ";
    else if (leg.state === "CHECKING") clipStatusLine = "Clip cũ vẫn giữ · Clip mới đang kiểm tra (202)";
    else if (leg.state === "UNKNOWN_OUTCOME") clipStatusLine = "Chưa xác nhận kết quả gửi · Cần tra cứu M19";
    else if (leg.state === "LOCAL_DRAFT") clipStatusLine = "Đã lưu tệp thay thế trên thiết bị · Chờ kết nối";
  }

  let stageHtml = "";
  if (up) {
    stageHtml = `<section class="stage-box" aria-live="polite">
      <div class="row-between">
        <strong>Tiến trình tệp & độ phủ</strong>
        <span class="mono" style="font-size:var(--type-label)">${esc(up.stageLabel)}</span>
      </div>
      <div class="stage-bar${up.percent === 100 ? " done" : ""}"><span style="width:${up.percent}%"></span></div>
      <div class="stage-steps">
        <div class="stage-step"><span>1. Tải tệp multipart (M25–M27)</span><strong>${esc(up.uploadStatus)}</strong></div>
        <div class="stage-step"><span>2. Xác minh tệp (M28/M29)</span><strong>${esc(up.verifyStatus)}</strong></div>
        <div class="stage-step"><span>3. Nộp clip chặng (M18 → 202)</span><strong>${esc(up.submitStatus)}</strong></div>
        <div class="stage-step"><span>4. Kết quả độ phủ (M19)</span><strong>${esc(up.coverageStatus)}</strong></div>
      </div>
      ${up.error ? `<div class="notice-box danger">${icon("alert")}<span>${esc(up.error)}</span></div>` : ""}
    </section>`;
  }

  let ctaBlock = "";
  if (isLockedVerified) {
    ctaBlock = `<div class="notice-box success">${icon("check")}<span>Chặng ${leg.order} đã đạt độ phủ. Không còn quyền thay thế clip.</span></div>`;
  } else if (isChecking) {
    ctaBlock = `<div class="stack-gap">
      <div class="notice-box info">${icon("clock")}<span>M18 đã tiếp nhận (HTTP 202) · Đang kiểm tra clip trên máy chủ. Chưa đánh dấu hoàn tất trước kết quả M19.</span></div>
      <button type="button" class="primary-cta" data-action="check-m19-result" ${state.offline ? "disabled" : ""}>Kiểm tra kết quả độ phủ (M19)</button>
    </div>`;
  } else if (isUnknown) {
    ctaBlock = `<div class="stack-gap">
      <div class="notice-box warn">${icon("alert")}<span>Chưa xác nhận được kết quả sau khi gửi (UNKNOWN_OUTCOME). Giữ nguyên khóa gửi cũ, tra cứu M19 trước khi phát lại.</span></div>
      <button type="button" class="primary-cta" data-action="reconcile-unknown" ${state.offline ? "disabled" : ""}>Đối chiếu kết quả (M19)</button>
    </div>`;
  } else {
    const label = leg.clip ? "Chọn clip thay thế" : "Chọn clip cho chặng này";
    ctaBlock = `<div class="stack-gap">
      <button type="button" class="primary-cta" data-action="open-clip-picker">${icon("upload")}<span>${label}</span></button>
      ${leg.state === "LOCAL_DRAFT" && !state.offline ? `<button type="button" class="secondary-cta" data-action="retry-draft-leg">Tải bản nháp lên ngay</button>` : ""}
    </div>`;
  }

  byId("workspace").innerHTML = `<div class="stack-gap">
    <section class="panel stack-gap" style="padding:16px">
      <div class="row-between">
        <strong style="font-size:var(--type-section)">${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong>
        ${chip(lst)}
      </div>
      <div class="map-mini-wrap">
        <div id="drone-map-leg" class="map-canvas" aria-label="Bản đồ chặng ${leg.order}"></div>
        <span class="map-mini-pill">${icon("pin")}<span>Chặng ${leg.order} · Dải ${esc(leg.stripId)}</span></span>
        <button type="button" class="map-expand-btn" data-action="open-full-map" aria-label="Mở rộng bản đồ">${icon("expand")}<span>Bản đồ</span></button>
      </div>
      ${gaps.length ? `<div class="leg-gap-note">${icon("alert")}<span>Thiếu đoạn ${gaps.map(g => `${fmtKm(g.fromM)} – ${fmtKm(g.toM)} (${esc(g.stripId)})`).join(" · ")}</span></div>` : ""}
      ${leg.reason ? `<p class="hint" style="color:var(--secondary)">${esc(leg.reason)}</p>` : ""}
    </section>

    <section class="stack-gap" aria-labelledby="current-clip-title">
      <h2 id="current-clip-title">Clip hiện tại</h2>
      <button type="button" class="clip-row" data-action="inspect-clip" ${leg.clip ? "" : "disabled"}>
        <span class="clip-thumb">${icon("video")}</span>
        <span class="clip-info">
          <strong>${leg.clip ? `Clip chặng ${leg.order} · ${esc(leg.clip.fileName)}` : `Chặng ${leg.order} chưa có clip`}</strong>
          <small>${esc(clipStatusLine)}</small>
        </span>
        ${leg.clip ? icon("right") : ""}
      </button>
    </section>

    ${stageHtml}
    ${ctaBlock}
  </div>`;

  mountDroneMap("drone-map-leg", m, leg.legId, false);
}

/* ---------- Screen: Full Interactive Map ---------- */

function renderFullMap() {
  const m = missionById(state.missionId);
  const gapText = m.missingIntervals.length
    ? m.missingIntervals.map(iv => `Dải ${iv.stripId}: ${fmtKm(iv.fromM)} – ${fmtKm(iv.toM)}`).join(" · ")
    : "Không có khoảng thiếu độ phủ";

  byId("workspace").innerHTML = `<div class="stack-gap">
    <div class="map-full">
      <div id="drone-map-full" class="map-canvas" aria-label="Bản đồ toàn tuyến ${esc(m.code)}"></div>
      <span class="map-mini-pill">${icon("map")}<span>${esc(m.code)} · ${m.lengthKm} km</span></span>
    </div>
    <div class="map-legend-drone">
      <span><i class="legend-ok"></i>Chặng đạt</span>
      <span><i class="legend-pending"></i>Chặng đang xử lý</span>
      <span><i class="legend-gap"></i>Khoảng thiếu (M19)</span>
      <span>MapLibre</span>
    </div>
    <section class="panel stack-gap" style="padding:14px">
      <strong>${esc(m.routeLabel)}</strong>
      <p class="hint">${esc(gapText)}. Chỉ dẫn tới tuyến được giao, không tạo điểm tiếp cận Drone.</p>
      <div class="chip-row">
        ${m.legs.map(l => `<button type="button" class="secondary-cta" style="width:auto;min-height:44px;padding:6px 12px" data-action="open-leg" data-value="${esc(l.legId)}">Chặng ${l.order}</button>`).join("")}
      </div>
    </section>
  </div>`;

  mountDroneMap("drone-map-full", m, null, true);
}

/* ---------- Screen: Sync (M25-M29, M18, M19 Queue) ---------- */

function renderSync() {
  const items = queueItems();
  const drafts = items.filter(i => i.leg.state === "LOCAL_DRAFT").length;
  const checking = items.filter(i => i.leg.state === "CHECKING").length;
  const unknown = items.filter(i => i.leg.state === "UNKNOWN_OUTCOME").length;

  byId("sync").innerHTML = `<div class="stack-gap">
    <section class="panel stack-gap" style="padding:16px">
      <div class="row-between">
        <span class="chip ${state.offline ? "warning" : "success"}">${icon(state.offline ? "wifiOff" : "wifi")}<span>${state.offline ? "Mất mạng" : "Có mạng"}</span></span>
        <button type="button" class="text-button" data-action="toggle-offline">${state.offline ? "Bật mạng mẫu" : "Thử mất mạng"}</button>
      </div>
      <h2 style="font-size:var(--type-sheet)">${items.length ? `${items.length} chặng đang xử lý` : "Hàng đợi clip trống"}</h2>
      <p class="hint">Tách riêng tiến độ tải tệp (M25–M29), trạng thái tiếp nhận clip (M18 · 202) và kết quả độ phủ (M19).</p>
      <div class="summary" style="border-top:1px solid var(--line);padding-top:10px">
        <div class="stat"><b>${drafts}</b><span>Lưu trên máy</span></div>
        <div class="stat"><b>${checking}</b><span>Đang kiểm tra</span></div>
        <div class="stat"><b>${unknown}</b><span>Chưa xác nhận</span></div>
      </div>
    </section>

    <section class="stack-gap">
      <h2>Hàng đợi theo chặng</h2>
      ${items.length
        ? items.map(({ mission, leg, upload }) => {
          const lst = LEG_STATUS[leg.state] || LEG_STATUS.PENDING;
          return `<button type="button" class="leg-card" data-action="open-mission-leg" data-mission="${esc(mission.missionId)}" data-leg="${esc(leg.legId)}">
            <div class="leg-card-top">
              <div>
                <span class="mono task-code">${esc(mission.code)}</span>
                <div class="leg-card-title">Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</div>
                <div class="leg-card-sub">${upload?.clip ? esc(upload.clip.fileName) : esc(leg.clip?.fileName || "Clip thay thế")}</div>
              </div>
              ${chip(lst)}
            </div>
          </button>`;
        }).join("")
        : `<div class="panel" style="padding:18px;text-align:center"><p>Không có tệp video hoặc clip chờ đồng bộ.</p><p class="hint" style="margin-top:4px">Chọn một chặng cần nộp bù trong Khảo sát để thử luồng tải và xác minh.</p></div>`}
    </section>

    <section class="panel stack-gap" style="padding:14px">
      <strong>Mô phỏng ngoại lệ đồng bộ (chỉ bản mẫu)</strong>
      <p class="hint">Kiểm tra phản hồi giao diện khi timeout sau POST hoặc xung đột phiên bản clip.</p>
      <div class="stack-gap">
        <button type="button" class="secondary-cta" data-action="sim-unknown">Giả lập Timeout sau POST (UNKNOWN_OUTCOME)</button>
        <button type="button" class="secondary-cta" data-action="sim-stale">Giả lập lỗi stale_clip ở Chặng 3 (DRN-021)</button>
      </div>
    </section>
  </div>`;
}

/* ---------- Screen: Profile ---------- */

function renderProfile() {
  const waitingCount = waitingMissions().length;
  const todoCount = state.missions.filter(m => ["ACCEPTED", "COVERAGE_GAP", "CHECKING"].includes(m.state)).length;
  const doneCount = state.missions.filter(m => m.state === "COMPLETED").length;
  const isDark = document.documentElement.dataset.theme === "dark";
  const isLarge = document.documentElement.dataset.fontScale === "150";

  byId("profile").innerHTML = `<div class="stack-gap">
    <section class="profile-banner">
      <div class="profile-avatar" aria-hidden="true">${esc(state.profile.shortName.slice(0, 1).toUpperCase())}</div>
      <div class="grow">
        <h2>${esc(state.profile.fullName)}</h2>
        <p>${esc(state.profile.roleLabel)}</p>
        <p>${esc(state.profile.team)}</p>
      </div>
    </section>

    <section class="panel" style="padding:8px 4px">
      <div class="summary">
        <button type="button" class="stat" data-action="profile-jump" data-value="waiting"><b>${waitingCount}</b><span>Chờ nhận</span></button>
        <button type="button" class="stat" data-action="profile-jump" data-value="todo"><b>${todoCount}</b><span>Cần làm</span></button>
        <button type="button" class="stat" data-action="profile-jump" data-value="done"><b>${doneCount}</b><span>Đạt độ phủ</span></button>
      </div>
    </section>

    <section class="panel stack-gap" style="padding:16px">
      <div class="row-between">
        <h2>Thông tin tài khoản</h2>
        <button type="button" class="text-button" data-action="edit-profile" ${state.offline ? "disabled" : ""}>Chỉnh sửa</button>
      </div>
      <div class="task-facts">
        <div class="line"><span>Họ tên</span><strong>${esc(state.profile.fullName)}</strong></div>
        <div class="line"><span>Email nội bộ</span><strong>${esc(state.profile.email)}</strong></div>
        <div class="line"><span>Số điện thoại</span><strong>${esc(state.profile.phone)}</strong></div>
        <div class="line"><span>Đơn vị</span><strong>Bê tông Hoàng Hải</strong></div>
      </div>
      ${state.offline ? `<p class="hint">Đang mất mạng · Chỉ xem thông tin tài khoản.</p>` : ""}
    </section>

    <section class="panel stack-gap" style="padding:16px">
      <h2>Hiển thị</h2>
      <div class="switch-row">
        <span>Giao diện</span>
        <div class="seg-mini" role="group" aria-label="Chế độ màu">
          <button type="button" data-action="set-theme" data-value="light" aria-pressed="${!isDark}">Sáng</button>
          <button type="button" data-action="set-theme" data-value="dark" aria-pressed="${isDark}">Tối</button>
        </div>
      </div>
      <div class="switch-row" style="border-top:1px solid var(--line)">
        <span>Cỡ chữ kiểm thử</span>
        <div class="seg-mini" role="group" aria-label="Tỷ lệ cỡ chữ">
          <button type="button" data-action="set-font" data-value="100" aria-pressed="${!isLarge}">100%</button>
          <button type="button" data-action="set-font" data-value="150" aria-pressed="${isLarge}">150%</button>
        </div>
      </div>
      <p class="hint">Thiết lập giao diện được lưu cục bộ. Dữ liệu chuyến bay mẫu sẽ đặt lại khi tải lại trang.</p>
    </section>
  </div>`;
}

/* ---------- Master Render ---------- */

function render() {
  disposeDroneMap();
  ["home", "missions", "sync", "profile", "workspace"].forEach(id => {
    const el = byId(id);
    const isWorkspace = state.screen === "mission" || state.screen === "leg" || state.screen === "map";
    el.hidden = isWorkspace ? id !== "workspace" : id !== state.screen;
  });

  updateTopbarAndDock();

  if (state.screen === "home") renderHome();
  else if (state.screen === "missions") renderMissions();
  else if (state.screen === "sync") renderSync();
  else if (state.screen === "profile") renderProfile();
  else if (state.screen === "mission") renderMissionDetail();
  else if (state.screen === "leg") renderLegDetail();
  else if (state.screen === "map") renderFullMap();
}

/* ---------- Sheets ---------- */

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

function openClipPickerSheet() {
  const m = missionById(state.missionId);
  const leg = legById(m, state.legId);
  const replaces = leg.clip ? leg.clip.clipId : null;

  const options = SAMPLE_CLIPS.map((c, idx) => `
    <button type="button" class="select-option" data-action="select-sample-clip" data-value="${esc(c.id)}" aria-selected="${idx === 0}">
      <span class="grow">
        <strong style="display:block">${esc(c.fileName)}</strong>
        <small>${c.sizeMb} MB · ${c.duration} · ${esc(c.note)}</small>
      </span>
      <span class="check-mark">${icon("check")}</span>
    </button>`).join("");

  openSheet(replaces ? "Đối chiếu và nộp clip thay thế" : "Đối chiếu và nộp clip chặng", `<div class="stack-gap">
    <div class="panel" style="padding:12px;background:var(--surface-subtle)">
      <div class="line"><span>Chặng mục tiêu</span><strong>Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong></div>
      <div class="line"><span>Dải bay (stripId)</span><strong class="mono">${esc(leg.stripId)}</strong></div>
      <div class="line"><span>Phiên bản tuyến</span><strong class="mono">${esc(m.geometryVersion)}</strong></div>
      ${replaces ? `<div class="line"><span>Thay thế clip (replacesClipId)</span><strong class="mono">${esc(replaces)}</strong></div>` : ""}
    </div>
    <div>
      <span class="field-label">Chọn tệp video 4K RGB mẫu</span>
      <div class="stack-gap" id="clip-choice-list">${options}</div>
    </div>
    ${state.offline
      ? `<div class="notice-box warn">${icon("wifiOff")}<span>Đang mất mạng · Tệp sẽ lưu nháp trên máy theo đúng chặng ${leg.order} và chưa gửi lên máy chủ.</span></div>
         <button type="button" class="primary-cta" data-action="confirm-clip-upload" data-clip="${esc(SAMPLE_CLIPS[0].id)}">Lưu nháp trên thiết bị</button>`
      : `<p class="hint">Clip cũ được giữ nguyên tới khi M19 xác nhận độ phủ. Không ảnh hưởng các chặng còn lại.</p>
         <button type="button" class="primary-cta" data-action="confirm-clip-upload" data-clip="${esc(SAMPLE_CLIPS[0].id)}">Xác nhận tải và nộp clip</button>`}
  </div>`);
}

function runClipUploadFlow(clipId) {
  if (state.busy) return;
  const m = missionById(state.missionId);
  const leg = legById(m, state.legId);
  const sample = SAMPLE_CLIPS.find(c => c.id === clipId) || SAMPLE_CLIPS[0];
  closeSheet();

  if (state.offline) {
    leg.state = "LOCAL_DRAFT";
    state.pendingUploadByLeg[leg.legId] = {
      clip: sample,
      stageLabel: "Chờ kết nối",
      percent: 0,
      uploadStatus: "Đã lưu trên thiết bị",
      verifyStatus: "Chưa gửi",
      submitStatus: "Chưa nộp M18",
      coverageStatus: "Chờ đồng bộ",
      replacesClipId: leg.clip?.clipId || null
    };
    showToast(`Đã lưu nháp clip cho Chặng ${leg.order} trên thiết bị.`);
    render();
    return;
  }

  state.busy = true;
  state.pendingUploadByLeg[leg.legId] = {
    clip: sample,
    stageLabel: "M25–M27 · 45%",
    percent: 45,
    uploadStatus: "Đang tải tệp (45%)",
    verifyStatus: "Chờ hoàn tất tải",
    submitStatus: "Chờ tệp VERIFIED",
    coverageStatus: "Chờ M18",
    replacesClipId: leg.clip?.clipId || null
  };
  render();

  setTimeout(() => {
    const up = state.pendingUploadByLeg[leg.legId];
    if (!up) { state.busy = false; return; }
    up.stageLabel = "M28/M29 · Đang xác minh";
    up.percent = 80;
    up.uploadStatus = "Hoàn tất tải (100%)";
    up.verifyStatus = "202 · Đang xác minh tệp";
    render();
  }, 450);

  setTimeout(() => {
    const up = state.pendingUploadByLeg[leg.legId];
    if (!up) { state.busy = false; return; }
    up.stageLabel = "M18 · 202 Đang kiểm tra";
    up.percent = 100;
    up.verifyStatus = "VERIFIED";
    up.submitStatus = "HTTP 202 · Đang kiểm tra clip";
    up.coverageStatus = "Chờ kết quả M19";
    leg.state = "CHECKING";
    if (m.state === "ACCEPTED") m.state = "CHECKING";
    state.busy = false;
    showToast(`Đã nộp clip Chặng ${leg.order} (202 · Đang kiểm tra clip).`);
    render();
  }, 950);
}

function openM19ResultSheet() {
  const m = missionById(state.missionId);
  const leg = legById(m, state.legId);
  openSheet("Mô phỏng kết quả đọc lại M19", `<div class="stack-gap">
    <p class="hint">Chọn kết quả máy chủ trả về cho <strong>Chặng ${leg.order} (${esc(m.code)})</strong> khi gọi M19:</p>
    <button type="button" class="primary-cta" data-action="resolve-m19-ok">Đạt độ phủ (complete = true)</button>
    <button type="button" class="secondary-cta" data-action="resolve-m19-stale">Lỗi stale_clip (clip đã đổi ở thiết bị khác)</button>
    <button type="button" class="secondary-cta" data-action="resolve-m19-gap">Vẫn còn thiếu độ phủ (50 m cuối)</button>
  </div>`);
}

function openScreenPickerSheet() {
  const isDark = document.documentElement.dataset.theme === "dark";
  const isLarge = document.documentElement.dataset.fontScale === "150";
  openSheet("Màn hình và kịch bản mẫu Drone", `<div class="stack-gap">
    <div>
      <span class="field-label">Chuyển nhanh màn hình</span>
      <div class="stack-gap">
        <button type="button" class="select-option" data-action="jump-screen" data-value="home"><span>Trang chủ Drone</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-screen" data-value="missions"><span>Khảo sát · Danh sách chuyến (M15)</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-mission" data-value="m-021-uuid"><span>Chi tiết DRN-021 · Cần nộp bù Chặng 3</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-leg" data-mission="m-021-uuid" data-leg="leg-021-3"><span>Chi tiết Chặng 3 · Thay clip (M18/M19)</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-mission" data-value="m-025-uuid"><span>Nhận / Từ chối chuyến DRN-025 (M32/M17)</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-mission" data-value="m-028-uuid"><span>Chuyến giao lại DRN-028 (chỉ có Nhận · chữ dài)</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-screen" data-value="sync"><span>Đồng bộ clip & ngoại lệ</span>${icon("right")}</button>
        <button type="button" class="select-option" data-action="jump-screen" data-value="profile"><span>Hồ sơ Operator</span>${icon("right")}</button>
      </div>
    </div>
    <div>
      <span class="field-label">Trạng thái danh sách Khảo sát</span>
      <div class="chip-row">
        ${[["ready","Đầy đủ"],["loading","Đang tải"],["empty","Rỗng"],["error","Lỗi mạng"],["forbidden","Lỗi 403"]].map(([k, lbl]) =>
          `<button type="button" class="secondary-cta" style="width:auto;min-height:42px;padding:6px 12px" data-action="set-scenario" data-value="${k}">${lbl}</button>`
        ).join("")}
      </div>
    </div>
    <div class="switch-row">
      <span>Giao diện</span>
      <div class="seg-mini">
        <button type="button" data-action="set-theme" data-value="light" aria-pressed="${!isDark}">Sáng</button>
        <button type="button" data-action="set-theme" data-value="dark" aria-pressed="${isDark}">Tối</button>
      </div>
    </div>
    <div class="switch-row">
      <span>Cỡ chữ</span>
      <div class="seg-mini">
        <button type="button" data-action="set-font" data-value="100" aria-pressed="${!isLarge}">100%</button>
        <button type="button" data-action="set-font" data-value="150" aria-pressed="${isLarge}">150%</button>
      </div>
    </div>
    <div class="pair">
      <button type="button" class="secondary-cta" data-action="toggle-offline">${state.offline ? "Bật mạng" : "Tắt mạng"}</button>
      <button type="button" class="secondary-cta" data-action="toggle-webgl">${state.simulateWebGLError ? "Bật WebGL" : "Lỗi WebGL"}</button>
    </div>
    <button type="button" class="danger-cta" data-action="reset-all">Đặt lại dữ liệu mẫu</button>
  </div>`);
}

/* ---------- Event Delegation ---------- */

document.addEventListener("click", e => {
  const btn = e.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  const act = btn.dataset.action;
  const val = btn.dataset.value;

  if (act === "close-sheet") { closeSheet(); return; }
  if (act === "screen-picker") { openScreenPickerSheet(); return; }
  if (act === "notices") {
    openSheet("Thông báo chuyến bay", `<div class="stack-gap">
      <div class="notice-box danger">${icon("alert")}<div><strong>DRN-021 · Thiếu độ phủ Chặng 3</strong><br>Cần nộp bù đoạn Km6+200 – Km6+450 (dải S1-R).</div></div>
      <div class="notice-box warn">${icon("inbox")}<div><strong>DRN-028 · Chuyến chuyển giao lại</strong><br>Cần xác nhận nhận chuyến trước 21:00 hôm nay.</div></div>
    </div>`, btn);
    return;
  }

  if (act === "nav") {
    state.screen = val;
    state.prevTab = val;
    window.scrollTo(0, 0);
    render();
    return;
  }

  if (act === "back") {
    if (state.screen === "map") {
      state.screen = "mission";
      render();
    } else if (state.screen === "leg") {
      state.screen = "mission";
      render();
    } else {
      state.screen = state.prevTab;
      render();
      requestAnimationFrame(() => window.scrollTo(0, state.prevScrollY));
    }
    return;
  }

  /* Home calendar & scopes */
  if (act === "pick-day") { state.scope = { kind: "date", day: Number(val) }; render(); return; }
  if (act === "today") { state.scope = { kind: "date", day: TODAY }; state.weekStart = weekStartOf(TODAY); render(); return; }
  if (act === "prev-week") { state.weekStart -= 7; render(); return; }
  if (act === "next-week") { state.weekStart += 7; render(); return; }
  if (act === "scope-gap") { state.scope = { kind: "gap" }; render(); return; }
  if (act === "scope-waiting") { state.scope = { kind: "waiting" }; render(); return; }
  if (act === "scope-nodue") { state.scope = { kind: "nodue" }; render(); return; }
  if (act === "all-missions") { state.screen = "missions"; state.prevTab = "missions"; window.scrollTo(0, 0); render(); return; }
  if (act === "quick-receive") {
    const w = waitingMissions()[0];
    if (w) {
      state.prevTab = "home"; state.prevScrollY = window.scrollY;
      state.missionId = w.missionId; state.screen = "mission"; window.scrollTo(0, 0); render();
    } else {
      showToast("Không còn chuyến chờ nhận.");
    }
    return;
  }
  if (act === "quick-supplement") {
    const m = gapMissions()[0];
    const l = m?.legs.find(x => x.state === "NEEDS_SUPPLEMENT");
    if (m && l) {
      state.prevTab = "home"; state.prevScrollY = window.scrollY;
      state.missionId = m.missionId; state.legId = l.legId; state.screen = "leg"; window.scrollTo(0, 0); render();
    }
    return;
  }

  /* Missions list */
  if (act === "segment") { state.filters.group = val; render(); return; }
  if (act === "clear-filters") { state.filters = { group: "active", status: "all", coverage: "all", search: "" }; render(); return; }
  if (act === "refresh-missions") { showToast("Đã làm mới danh sách chuyến bay (M15)."); render(); return; }
  if (act === "reset-scenario") { state.scenario = "ready"; render(); return; }
  if (act === "open-waiting-sheet") {
    const list = waitingMissions();
    openSheet("Chuyến chờ tiếp nhận", `<div class="stack-gap">${list.map(m =>
      `<button type="button" class="select-option" data-action="jump-mission" data-value="${esc(m.missionId)}">
        <span class="grow"><strong class="mono">${esc(m.code)}</strong> · ${esc(m.title)}<br><small>${m.reassigned ? "Chuyển giao lại · Chỉ nhận" : "Giao mới · Nhận hoặc từ chối"}</small></span>
        ${icon("right")}
      </button>`).join("")}</div>`, btn);
    return;
  }
  if (act === "open-filters") {
    openSheet("Lọc chuyến bay", `<div class="stack-gap">
      <div>
        <span class="field-label">Trạng thái tiếp nhận</span>
        <div class="stack-gap">
          ${[["all","Tất cả"],["waiting","Chờ nhận"],["gap","Cần nộp bù"],["accepted","Đang thực hiện"]].map(([k, lbl]) =>
            `<button type="button" class="select-option" data-action="apply-filter-status" data-value="${k}" aria-selected="${state.filters.status === k}"><span>${lbl}</span>${state.filters.status === k ? icon("check") : ""}</button>`
          ).join("")}
        </div>
      </div>
      <div>
        <span class="field-label">Độ phủ (M19)</span>
        <div class="stack-gap">
          ${[["all","Tất cả"],["missing","Còn thiếu độ phủ"],["complete","Đạt đủ độ phủ"]].map(([k, lbl]) =>
            `<button type="button" class="select-option" data-action="apply-filter-cov" data-value="${k}" aria-selected="${state.filters.coverage === k}"><span>${lbl}</span>${state.filters.coverage === k ? icon("check") : ""}</button>`
          ).join("")}
        </div>
      </div>
      <button type="button" class="primary-cta" data-action="close-sheet">Áp dụng</button>
    </div>`, btn);
    return;
  }
  if (act === "apply-filter-status") { state.filters.status = val; closeSheet(); render(); return; }
  if (act === "apply-filter-cov") { state.filters.coverage = val; closeSheet(); render(); return; }

  /* Open mission / leg / map */
  if (act === "open-mission") {
    if (state.screen === "home" || state.screen === "missions") {
      state.prevTab = state.screen;
      state.prevScrollY = window.scrollY;
    }
    state.missionId = val;
    state.screen = "mission";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "open-leg") {
    state.legId = val;
    state.screen = "leg";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "open-mission-leg") {
    state.prevTab = "sync";
    state.prevScrollY = window.scrollY;
    state.missionId = btn.dataset.mission;
    state.legId = btn.dataset.leg;
    state.screen = "leg";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "open-full-map") {
    state.screen = "map";
    window.scrollTo(0, 0);
    render();
    return;
  }

  /* M32 & M17 accept / decline */
  if (act === "pick-drone") {
    const m = missionById(state.missionId);
    const cur = state.selectedDroneByMission[m.missionId] || "";
    openSheet("Chọn Drone hợp lệ (M32)", `<div class="stack-gap">
      ${ELIGIBLE_DRONES.map(d => `<button type="button" class="select-option" data-action="choose-drone" data-value="${esc(d.droneId)}" aria-selected="${cur === d.droneId}">
        <span class="grow"><strong style="display:block">${esc(d.displayName)}</strong><small>${esc(d.camera)} · RTK</small></span>
        ${cur === d.droneId ? icon("check") : ""}
      </button>`).join("")}
    </div>`, btn);
    return;
  }
  if (act === "choose-drone") {
    state.selectedDroneByMission[state.missionId] = val;
    closeSheet();
    render();
    return;
  }
  if (act === "accept-mission") {
    if (state.busy || state.offline) return;
    const m = missionById(state.missionId);
    const droneId = state.selectedDroneByMission[m.missionId];
    const drone = ELIGIBLE_DRONES.find(d => d.droneId === droneId);
    if (!drone) { showToast("Vui lòng chọn Drone hợp lệ."); return; }
    m.state = "ACCEPTED";
    m.droneId = drone.droneId;
    m.droneName = drone.displayName;
    m.etag = `"v-acc-${Date.now()}"`;
    showToast(`Đã nhận chuyến ${m.code} với ${drone.displayName}.`);
    render();
    return;
  }
  if (act === "open-decline") {
    const m = missionById(state.missionId);
    openSheet(`Từ chối chuyến ${m.code}`, `<div class="stack-gap">
      <p class="hint">Gửi M17 (decision = DECLINE, droneId = null). Vui lòng nêu rõ lý do kỹ thuật hoặc thời tiết.</p>
      <div>
        <label class="field-label" for="decline-reason-input">Lý do từ chối</label>
        <textarea id="decline-reason-input" class="text-area" aria-describedby="decline-err" placeholder="Ví dụ: Gió giật mạnh vượt ngưỡng an toàn bay..."></textarea>
        <div id="decline-err" class="field-error" hidden></div>
      </div>
      <button type="button" class="danger-cta" data-action="confirm-decline">Xác nhận từ chối</button>
    </div>`, btn);
    return;
  }
  if (act === "confirm-decline") {
    const input = byId("decline-reason-input");
    const err = byId("decline-err");
    const text = (input?.value || "").trim();
    if (text.length < 5) {
      err.hidden = false;
      err.innerHTML = `${icon("alert")}<span>Vui lòng nhập lý do tối thiểu 5 ký tự.</span>`;
      input?.focus();
      return;
    }
    const m = missionById(state.missionId);
    m.state = "DECLINED";
    m.declineReason = text;
    closeSheet();
    showToast(`Đã từ chối chuyến ${m.code}.`);
    render();
    return;
  }

  /* Leg clip inspection & upload */
  if (act === "inspect-clip") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    if (!leg.clip) return;
    openSheet(`Clip chặng ${leg.order}`, `<div class="stack-gap">
      <div class="panel" style="padding:14px;background:var(--surface-subtle)">
        <div class="line"><span>Tệp video</span><strong style="overflow-wrap:anywhere">${esc(leg.clip.fileName)}</strong></div>
        <div class="line"><span>Mã clip (clipId)</span><strong class="mono">${esc(leg.clip.clipId)}</strong></div>
        <div class="line"><span>Dung lượng / Thời lượng</span><strong>${leg.clip.sizeMb} MB · ${leg.clip.duration}</strong></div>
        <div class="line"><span>Telemetry GPS</span><strong>${esc(leg.clip.gpsMode)}</strong></div>
        <div class="line"><span>Thời điểm tải</span><strong>${fmtTimed(leg.clip.uploadedAt)}</strong></div>
      </div>
      <p class="hint">Video 4K RGB mẫu không phát trực tiếp trong bản xem trước tĩnh.</p>
      <button type="button" class="primary-cta" data-action="close-sheet">Đóng</button>
    </div>`, btn);
    return;
  }
  if (act === "open-clip-picker") { openClipPickerSheet(); return; }
  if (act === "select-sample-clip") {
    byId("clip-choice-list")?.querySelectorAll(".select-option").forEach(el => {
      el.setAttribute("aria-selected", String(el.dataset.value === val));
    });
    const confirmBtn = sheetContent.querySelector("[data-action='confirm-clip-upload']");
    if (confirmBtn) confirmBtn.dataset.clip = val;
    return;
  }
  if (act === "confirm-clip-upload") { runClipUploadFlow(btn.dataset.clip); return; }
  if (act === "retry-draft-leg") {
    const up = state.pendingUploadByLeg[state.legId];
    runClipUploadFlow(up?.clip?.id || SAMPLE_CLIPS[0].id);
    return;
  }
  if (act === "refresh-coverage") { showToast("Đã đọc lại độ phủ M19 từ dữ liệu hiện hành."); render(); return; }
  if (act === "check-m19-result") { openM19ResultSheet(); return; }
  if (act === "resolve-m19-ok") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    const up = state.pendingUploadByLeg[leg.legId];
    leg.state = "VERIFIED";
    leg.reason = null;
    leg.clip = {
      clipId: `clip-${leg.legId}-v2`,
      fileName: up?.clip?.fileName || SAMPLE_CLIPS[0].fileName,
      sizeMb: up?.clip?.sizeMb || 412,
      duration: up?.clip?.duration || "04:18",
      uploadedAt: Date.now(),
      gpsMode: up?.clip?.embeddedGps === false ? `Telemetry ${up.clip.telemetryName}` : "GPS nhúng đạt",
      version: "2"
    };
    m.missingIntervals = m.missingIntervals.filter(iv => iv.legId !== leg.legId);
    if (m.legs.every(l => l.state === "VERIFIED") && m.missingIntervals.length === 0) {
      m.complete = true;
      m.state = "COMPLETED";
    }
    delete state.pendingUploadByLeg[leg.legId];
    closeSheet();
    showToast(`M19 xác nhận Chặng ${leg.order} đạt độ phủ. Các chặng khác giữ nguyên.`);
    render();
    return;
  }
  if (act === "resolve-m19-stale") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    leg.state = "NEEDS_SUPPLEMENT";
    leg.clip = { ...(leg.clip || {}), clipId: `clip-${leg.legId}-v-remote`, version: "remote" };
    state.pendingUploadByLeg[leg.legId] = {
      ...(state.pendingUploadByLeg[leg.legId] || { clip: SAMPLE_CLIPS[0] }),
      stageLabel: "Lỗi stale_clip",
      percent: 100,
      uploadStatus: "Hoàn tất",
      verifyStatus: "VERIFIED",
      submitStatus: "409 · stale_clip",
      coverageStatus: "Cần tải lại chặng",
      error: "Clip hiện tại đã được thay đổi trên thiết bị khác (stale_clip). Đã tải lại mã clip mới, vui lòng chọn và xác nhận lại."
    };
    closeSheet();
    showToast("Lỗi stale_clip · Đã nạp lại phiên bản chặng mới.");
    render();
    return;
  }
  if (act === "resolve-m19-gap") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    leg.state = "NEEDS_SUPPLEMENT";
    leg.reason = "Vẫn còn thiếu 50 m ở cuối dải bay theo M19. Cần bay bổ sung đoạn còn thiếu.";
    delete state.pendingUploadByLeg[leg.legId];
    closeSheet();
    showToast(`Chặng ${leg.order} vẫn còn thiếu độ phủ.`);
    render();
    return;
  }
  if (act === "reconcile-unknown") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    leg.state = "CHECKING";
    if (state.pendingUploadByLeg[leg.legId]) {
      state.pendingUploadByLeg[leg.legId].stageLabel = "M18 · Đã tiếp nhận (202)";
      state.pendingUploadByLeg[leg.legId].submitStatus = "Đã khớp trên máy chủ (202)";
      state.pendingUploadByLeg[leg.legId].error = null;
    }
    showToast("Đã đối chiếu M19: clip đã được tiếp nhận, đang chờ kiểm tra.");
    render();
    return;
  }

  /* Sync simulations */
  if (act === "sim-unknown") {
    const m = missionById("m-021-uuid");
    const leg = legById(m, "leg-021-3");
    leg.state = "UNKNOWN_OUTCOME";
    state.pendingUploadByLeg[leg.legId] = {
      clip: SAMPLE_CLIPS[0],
      stageLabel: "UNKNOWN_OUTCOME",
      percent: 100,
      uploadStatus: "Hoàn tất (100%)",
      verifyStatus: "VERIFIED",
      submitStatus: "Timeout sau POST · Chưa rõ kết quả",
      coverageStatus: "Chờ đối chiếu M19",
      error: "Mất phản hồi sau khi gửi M18. Giữ nguyên Idempotency-Key cũ, không tạo yêu cầu mới."
    };
    showToast("Đã mô phỏng UNKNOWN_OUTCOME cho DRN-021 · Chặng 3.");
    render();
    return;
  }
  if (act === "sim-stale") {
    state.missionId = "m-021-uuid";
    state.legId = "leg-021-3";
    state.screen = "leg";
    const m = missionById("m-021-uuid");
    const leg = legById(m, "leg-021-3");
    leg.state = "NEEDS_SUPPLEMENT";
    state.pendingUploadByLeg[leg.legId] = {
      clip: SAMPLE_CLIPS[0],
      stageLabel: "Lỗi stale_clip",
      percent: 100,
      uploadStatus: "Hoàn tất",
      verifyStatus: "VERIFIED",
      submitStatus: "409 · stale_clip",
      coverageStatus: "Cần chọn lại",
      error: "Clip hiện tại của Chặng 3 đã thay đổi ở phiên khác (stale_clip). Tải lại chặng trước khi thay."
    };
    render();
    return;
  }

  /* Profile & Settings */
  if (act === "profile-jump") {
    state.screen = "missions";
    state.prevTab = "missions";
    if (val === "waiting") { state.filters = { group: "active", status: "waiting", coverage: "all", search: "" }; }
    else if (val === "todo") { state.filters = { group: "active", status: "all", coverage: "all", search: "" }; }
    else { state.filters = { group: "done", status: "all", coverage: "all", search: "" }; }
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "edit-profile") {
    openSheet("Sửa hồ sơ mẫu", `<div class="stack-gap">
      <div>
        <label class="field-label" for="prof-name">Họ tên</label>
        <input id="prof-name" class="text-input" value="${esc(state.profile.fullName)}" aria-describedby="prof-err">
      </div>
      <div>
        <label class="field-label" for="prof-phone">Số điện thoại</label>
        <input id="prof-phone" class="text-input" value="${esc(state.profile.phone)}" inputmode="tel">
      </div>
      <div id="prof-err" class="field-error" hidden></div>
      <button type="button" class="primary-cta" data-action="save-profile">Lưu thay đổi</button>
    </div>`, btn);
    return;
  }
  if (act === "save-profile") {
    const name = (byId("prof-name")?.value || "").trim();
    const phone = (byId("prof-phone")?.value || "").trim();
    const err = byId("prof-err");
    if (!name || !/^[0-9\s+]{9,15}$/.test(phone)) {
      err.hidden = false;
      err.innerHTML = `${icon("alert")}<span>Vui lòng nhập họ tên và số điện thoại hợp lệ.</span>`;
      return;
    }
    state.profile.fullName = name;
    state.profile.shortName = name.split(/\s+/).at(-1) || name;
    state.profile.phone = phone;
    closeSheet();
    showToast("Đã cập nhật hồ sơ trong phiên mẫu.");
    render();
    return;
  }

  if (act === "set-theme") {
    document.documentElement.dataset.theme = val;
    document.documentElement.classList.toggle("dark", val === "dark");
    byId("theme-color")?.setAttribute("content", val === "dark" ? "#0e0c0d" : "#efece6");
    try { localStorage.setItem("roadguard.drone.theme", val); } catch { /* ignore */ }
    if (sheet.open) closeSheet();
    render();
    return;
  }
  if (act === "set-font") {
    if (val === "150") document.documentElement.dataset.fontScale = "150";
    else delete document.documentElement.dataset.fontScale;
    try { localStorage.setItem("roadguard.drone.fontScale", val); } catch { /* ignore */ }
    if (sheet.open) closeSheet();
    render();
    return;
  }

  /* Screen picker shortcuts */
  if (act === "jump-screen") {
    closeSheet();
    state.screen = val; state.prevTab = val; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "jump-mission") {
    closeSheet();
    state.prevTab = "missions"; state.missionId = val; state.screen = "mission"; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "jump-leg") {
    closeSheet();
    state.prevTab = "missions"; state.missionId = btn.dataset.mission; state.legId = btn.dataset.leg; state.screen = "leg"; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "set-scenario") {
    closeSheet();
    state.scenario = val; state.screen = "missions"; state.prevTab = "missions"; render();
    return;
  }
  if (act === "toggle-offline") {
    state.offline = !state.offline;
    if (sheet.open) closeSheet();
    showToast(state.offline ? "Đã bật chế độ mất mạng mẫu." : "Đã khôi phục kết nối mạng mẫu.");
    render();
    return;
  }
  if (act === "toggle-webgl") {
    state.simulateWebGLError = !state.simulateWebGLError;
    if (sheet.open) closeSheet();
    showToast(state.simulateWebGLError ? "Đã mô phỏng lỗi WebGL (hiển thị dự phòng dạng chữ)." : "Đã bật lại bản đồ MapLibre.");
    render();
    return;
  }
  if (act === "reset-all") {
    state.missions = createInitialMissions();
    state.pendingUploadByLeg = {};
    state.selectedDroneByMission = {};
    state.offline = false;
    state.simulateWebGLError = false;
    state.scenario = "ready";
    state.filters = { group: "active", status: "all", coverage: "all", search: "" };
    state.screen = "home";
    state.prevTab = "home";
    closeSheet();
    showToast("Đã đặt lại toàn bộ dữ liệu mẫu Drone.");
    render();
  }
});

document.addEventListener("input", e => {
  if (e.target.id === "mission-search") {
    state.filters.search = e.target.value;
    render();
    const el = byId("mission-search");
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }
});

sheet.addEventListener("click", e => {
  if (e.target === sheet) closeSheet();
});

hydrateIcons();
render();
