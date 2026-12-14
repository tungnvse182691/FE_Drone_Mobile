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
  return `<span class="badge" data-tone="${esc(statusObj.tone)}">${icon(statusObj.icon)}<span>${esc(statusObj.title)}</span></span>`;
}

function missionById(id) {
  return state.missions.find(m => m.missionId === id) || state.missions[0];
}

function legById(mission, legId) {
  return mission.legs.find(l => l.legId === legId) || mission.legs[0];
}

function waitingMissions() {
  return state.missions
    .filter(m => m.state === "ASSIGNED" || m.state === "REASSIGNED")
    .sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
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
    titleEl.textContent = "Bản đồ & GPS điểm báo";
    subEl.textContent = `${m.code} · ${(m.reportedWaypoints || []).length} điểm phản ánh trên tuyến`;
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
  const late = m.dueAt != null && m.dueDay < TODAY && st.group === "active";
  const dueStr = m.dueAt === null
    ? "Chưa có hạn"
    : fmtTime.format(m.dueAt) + (m.dueDay === TODAY ? "" : " · " + shortDate(m.dueDay));
  const assignedLine = (m.state === "ASSIGNED" || m.state === "REASSIGNED")
    ? `<span class="assigned-label">${icon("inbox")}Giao ${fmtTime.format(m.assignedAt)} · ${vnDay(m.assignedAt) === TODAY ? "Hôm nay" : shortDate(vnDay(m.assignedAt))}</span>`
    : "";

  return `<li><button type="button" class="task-row panel" data-action="open-mission" data-value="${esc(m.missionId)}">
    <span class="task-visual" style="background:var(--surface-subtle);border-radius:15px;display:grid;place-items:center;color:var(--accent-ink)">
      ${icon("drone")}
      <i>${icon(gapCount > 0 ? "alert" : "map")}</i>
    </span>
    <span class="task-info">
      <span class="row-meta"><strong class="task-code mono">${esc(m.code)}</strong>${chip(st)}</span>
      <span class="task-title">${esc(m.title)}</span>
      <span class="task-location">${icon("pin")}<span>${esc(m.routeLabel)}</span></span>
      <span class="deadline${late ? " late" : ""}">${icon("clock")}${late ? "Trễ hạn · " : m.dueAt ? "Hạn " : ""}${dueStr} · ${verifiedLegs}/${m.legs.length} chặng</span>
      ${assignedLine}
    </span>
  </button></li>`;
}

function missionListHtml(list) {
  return `<ul class="task-list">${list.map(missionCardHtml).join("")}</ul>`;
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

  const WEEKDAYS_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const weekButtons = Array.from({ length: 7 }, (_, i) => {
    const d = state.weekStart + i;
    const hasDue = state.missions.some(m => m.dueDay === d && MISSION_STATUS[m.state]?.group !== "other");
    const pressed = state.scope.kind === "date" && state.scope.day === d;
    return `<button type="button" class="day${hasDue ? " has-due" : ""}" data-action="pick-day" data-value="${d}" aria-pressed="${pressed}"${d === TODAY ? ' aria-current="date"' : ""}>
      <span class="weekday">${WEEKDAYS[i]}</span><span class="weekday-short">${WEEKDAYS_SHORT[i]}</span><span class="number">${asDate(d).slice(0, 2)}</span>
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
          <b>${icon("alert")}${gapCount}</b>Cần nộp bù
        </button>
        <button type="button" class="stat" data-action="scope-waiting" aria-pressed="${state.scope.kind === "waiting"}">
          <b>${icon("inbox")}${waitingCount}</b>Chờ nhận
        </button>
        <button type="button" class="stat" data-action="scope-nodue" aria-pressed="${state.scope.kind === "nodue"}">
          <b>${icon("file")}${noDueCount}</b>Chưa có hạn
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

    <div class="quick-links">
      <button type="button" class="quick-link primary" data-action="open-waiting-sheet">
        ${icon("inbox")}Nhận chuyến${waitingCount > 0 ? `<b id="waiting-count">${waitingCount}</b>` : ""}
      </button>
      <button type="button" class="quick-link" data-action="quick-supplement" ${firstGapLeg ? "" : "disabled"}>
        ${icon("upload")}Nộp clip bù
      </button>
    </div>

    <section class="home-tasks" aria-labelledby="home-list-title">
      <div class="section-top list-heading">
        <h2 id="home-list-title">${esc(heading)}</h2>
        <button type="button" class="text-button" data-action="all-missions">Xem tất cả</button>
      </div>
      <div class="results">
        ${scopedList.length
          ? missionListHtml([...scopedList].sort((a, b) => (a.state === "COMPLETED") - (b.state === "COMPLETED") || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)))
          : `<section class="empty-state panel"><h3>Không có chuyến bay</h3><p>Không có chuyến trong phạm vi đang xem.</p><button type="button" class="text-button" data-action="all-missions">Xem tất cả</button></section>`}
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
  const earliest = waiting[0]?.dueAt;
  const inboxHtml = waiting.length && state.scenario === "ready"
    ? `<div id="task-inbox">
        <button type="button" class="panel item intake" data-action="open-waiting-sheet">
          <span class="glyph">${icon("inbox")}</span>
          <span class="grow"><b>${waiting.length} chuyến chờ nhận</b><small>${earliest ? `Hạn gần nhất · ${fmtTime.format(earliest)} ngày ${shortDate(waiting[0].dueDay)}` : "Chưa có hạn nộp"}</small></span>
          ${icon("right")}
        </button>
      </div>`
    : "";

  const statusLabels = { waiting: "Chờ tiếp nhận", gap: "Cần nộp bù", accepted: "Đang thực hiện" };
  const covLabels = { missing: "Còn thiếu độ phủ", complete: "Đạt đủ độ phủ" };
  const activeFilters = [];
  if (state.filters.status !== "all") activeFilters.push(statusLabels[state.filters.status] || state.filters.status);
  if (state.filters.coverage !== "all") activeFilters.push(covLabels[state.filters.coverage] || state.filters.coverage);

  let bodyHtml = "";
  if (state.scenario === "loading") {
    bodyHtml = `<div class="loading panel" role="status"><p>Đang tải chuyến bay…</p><span class="skeleton-line"></span><span class="skeleton-line"></span><button type="button" class="text-button" data-action="reset-scenario">Xem kết quả tải mẫu</button></div>`;
  } else if (state.scenario === "forbidden") {
    bodyHtml = `<section class="empty-state panel"><h3>Không có quyền truy cập (403)</h3><p>Tài khoản hoặc phiên làm việc đã thay đổi. Dữ liệu phiên cũ đã được xóa khỏi màn hình.</p><button type="button" class="secondary-button" data-action="reset-scenario">Khôi phục phiên Operator mẫu</button></section>`;
  } else if (state.scenario === "error") {
    bodyHtml = `<section class="empty-state panel"><h3>Chưa tải được chuyến bay</h3><p>Kết nối máy chủ bị gián đoạn. Bạn có thể thử tải lại danh sách.</p><button type="button" class="primary" data-action="reset-scenario">Thử lại</button></section>`;
  } else if (state.scenario === "empty") {
    bodyHtml = `<section class="empty-state panel"><h3>Chưa có chuyến bay</h3><p>Khi PM phân công tuyến khảo sát Drone mới, chuyến bay sẽ xuất hiện tại đây.</p></section>`;
  } else {
    const list = filteredMissions().sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
    if (!list.length) {
      const hasSearchOnly = activeFilters.length === 0 && Boolean(state.filters.search.trim());
      bodyHtml = `<section class="empty-state panel"><h3>Không có chuyến bay</h3><p>Danh sách hiện không có chuyến phù hợp bộ lọc.</p>${hasSearchOnly ? `<button type="button" class="text-button" data-action="clear-filters">Xóa bộ lọc</button>` : ""}</section>`;
    } else {
      const gapList = list.filter(m => m.state === "COVERAGE_GAP" || m.legs.some(l => l.state === "NEEDS_SUPPLEMENT"));
      const restList = list.filter(m => !gapList.includes(m));
      const parts = [];
      if (gapList.length && state.filters.group === "active") {
        parts.push(`<section><h3 class="group-title late">Cần nộp bù <span>${gapList.length}</span></h3>${missionListHtml(gapList)}</section>`);
      }
      if (restList.length) {
        if (gapList.length && state.filters.group === "active") {
          parts.push(`<section><h3 class="group-title">Đang mở <span>${restList.length}</span></h3>${missionListHtml(restList)}</section>`);
        } else {
          parts.push(missionListHtml(restList));
        }
      }
      bodyHtml = parts.join("");
    }
  }

  byId("missions").innerHTML = `
    ${inboxHtml}
    <div class="search-controls">
      <label class="search-field">
        <span class="sr-only">Tìm mã chuyến, tuyến hoặc dải bay</span>
        <span>${icon("search")}</span>
        <input id="mission-search" type="search" value="${esc(state.filters.search)}" placeholder="Tìm mã, tuyến hoặc dải" autocomplete="off" maxlength="100">
      </label>
      <button type="button" class="icon-button control" data-action="refresh-missions" aria-label="Tải lại">${icon("refresh")}</button>
      <button type="button" class="icon-button control${activeFilters.length ? " is-filtered" : ""}" id="filter-toggle" data-action="open-filters" aria-label="Bộ lọc">${icon("filter")}</button>
    </div>

    <div class="segments" role="group" aria-label="Nhóm chuyến bay">
      <button type="button" data-action="segment" data-value="active" aria-pressed="${state.filters.group === "active"}">Đang mở</button>
      <button type="button" data-action="segment" data-value="done" aria-pressed="${state.filters.group === "done"}">Đạt độ phủ</button>
      <button type="button" data-action="segment" data-value="other" aria-pressed="${state.filters.group === "other"}">Khác</button>
    </div>

    <div class="active-filters"${activeFilters.length ? "" : " hidden"}>
      ${activeFilters.map(f => `<span class="badge">${esc(f)}</span>`).join("")}
      ${activeFilters.length ? `<button type="button" class="text-button" data-action="clear-filters">Xóa bộ lọc</button>` : ""}
    </div>

    <div class="results">${bodyHtml}</div>`;
}

/* ---------- Screen: Mission Detail (M16, M32, M17) ---------- */

function droneStepperHtml(steps, label = "Tiến trình") {
  const iconFor = st => st === "done" ? "checkCircle" : st === "danger" || st === "warn" ? "alert" : st === "current" ? "clock" : "file";
  return `<ol class="prep-list" aria-label="${esc(label)}">${steps.map(s =>
    `<li data-state="${s.state}"${s.state === "current" ? ' aria-current="step"' : ""}>
      ${icon(iconFor(s.state))}
      <span class="prep-step-copy"><b>${esc(s.title)}</b>${s.sub ? `<small>${esc(s.sub)}</small>` : ""}</span>
    </li>`
  ).join("")}</ol>`;
}

function missionStepperSteps(m, verifiedCount) {
  const declined = m.state === "DECLINED" || m.state === "CANCELLED";
  const waiting = m.state === "ASSIGNED" || m.state === "REASSIGNED";
  const step1 = declined ? { title: "1. Phản hồi chuyến (M17)", sub: m.state === "DECLINED" ? "Đã từ chối chuyến bay" : "Chuyến đã hủy", state: "danger" }
    : waiting ? { title: "1. Nhận chuyến & chọn Drone (M32/M17)", sub: "Chờ xác nhận nhận chuyến online", state: "current" }
    : { title: "1. Đã nhận chuyến (M17)", sub: m.droneName || "Đã chọn thiết bị", state: "done" };
  const allSubmitted = m.legs.every(l => l.state === "VERIFIED" || l.state === "CHECKING");
  const step2 = declined || waiting
    ? { title: "2. Bay & nộp clip từng chặng (M18)", sub: `0/${m.legs.length} chặng đạt`, state: "pending" }
    : m.complete ? { title: "2. Đã nộp đủ các chặng (M18)", sub: `${verifiedCount}/${m.legs.length} chặng đạt`, state: "done" }
    : m.missingIntervals.length ? { title: "2. Nộp bù chặng thiếu độ phủ", sub: `${verifiedCount}/${m.legs.length} chặng đạt · Thiếu ${m.missingIntervals.length} đoạn`, state: "danger" }
    : { title: "2. Bay & nộp clip từng chặng (M18)", sub: `${verifiedCount}/${m.legs.length} chặng đạt${allSubmitted ? " · Đang kiểm tra" : ""}`, state: "current" };
  const step3 = m.complete
    ? { title: "3. Đạt độ phủ toàn tuyến (M19)", sub: "complete = true", state: "done" }
    : { title: "3. Xác nhận độ phủ toàn tuyến (M19)", sub: "Chỉ hoàn tất khi M19 trả complete = true", state: "pending" };
  return [step1, step2, step3];
}

function legStepperSteps(m, leg, up) {
  const gaps = m.missingIntervals.filter(iv => iv.legId === leg.legId);
  if (leg.state === "VERIFIED") {
    return [
      { title: "1. Tải tệp video & telemetry (M25–M27)", sub: "Hoàn tất 100%", state: "done" },
      { title: "2. Xác minh tệp (M28/M29)", sub: "VERIFIED", state: "done" },
      { title: "3. Nộp clip chặng (M18)", sub: "Đã tiếp nhận (202)", state: "done" },
      { title: "4. Kết quả độ phủ (M19)", sub: "Đạt độ phủ toàn chặng", state: "done" }
    ];
  }
  if (leg.state === "LOCAL_DRAFT") {
    return [
      { title: "1. Tải tệp video & telemetry (M25–M27)", sub: "Đã lưu nháp trên thiết bị · Chờ kết nối", state: "warn" },
      { title: "2. Xác minh tệp (M28/M29)", sub: "Chưa tải lên máy chủ", state: "pending" },
      { title: "3. Nộp clip chặng (M18)", sub: "Chờ tệp VERIFIED", state: "pending" },
      { title: "4. Kết quả độ phủ (M19)", sub: "Chờ nộp clip", state: "pending" }
    ];
  }
  if (leg.state === "UNKNOWN_OUTCOME") {
    return [
      { title: "1. Tải tệp video & telemetry (M25–M27)", sub: "Hoàn tất 100%", state: "done" },
      { title: "2. Xác minh tệp (M28/M29)", sub: "VERIFIED", state: "done" },
      { title: "3. Nộp clip chặng (M18)", sub: "Timeout sau POST · UNKNOWN_OUTCOME", state: "warn" },
      { title: "4. Kết quả độ phủ (M19)", sub: "Cần đối chiếu M19 trước khi gửi lại", state: "pending" }
    ];
  }
  if (leg.state === "CHECKING") {
    return [
      { title: "1. Tải tệp video & telemetry (M25–M27)", sub: "Hoàn tất 100%", state: "done" },
      { title: "2. Xác minh tệp (M28/M29)", sub: "VERIFIED", state: "done" },
      { title: "3. Nộp clip chặng (M18)", sub: "HTTP 202 · Đang kiểm tra clip", state: "done" },
      { title: "4. Kết quả độ phủ (M19)", sub: "Đang chờ kết quả từ máy chủ", state: "current" }
    ];
  }
  if (leg.state === "NEEDS_SUPPLEMENT") {
    const gapText = gaps.length ? `Thiếu ${gaps.map(g => `${fmtKm(g.fromM)} – ${fmtKm(g.toM)}`).join(", ")}` : (leg.reason || "Cần thay clip mới");
    return [
      { title: "1. Tải tệp video & telemetry (M25–M27)", sub: up?.uploadStatus || "Clip cũ đã tải", state: "done" },
      { title: "2. Xác minh tệp (M28/M29)", sub: "VERIFIED", state: "done" },
      { title: "3. Nộp clip chặng (M18)", sub: up?.error ? "Bị từ chối · Cần chọn lại" : "Đã tiếp nhận clip cũ", state: up?.error ? "danger" : "done" },
      { title: "4. Kết quả độ phủ (M19)", sub: gapText, state: "danger" }
    ];
  }
  return [
    { title: "1. Tải tệp video & telemetry (M25–M27)", sub: up ? up.uploadStatus : "Chưa chọn clip cho chặng này", state: up ? "current" : "pending" },
    { title: "2. Xác minh tệp (M28/M29)", sub: up ? up.verifyStatus : "Chờ tải xong", state: up?.percent >= 80 ? "current" : "pending" },
    { title: "3. Nộp clip chặng (M18)", sub: "Gửi sau khi tệp VERIFIED", state: "pending" },
    { title: "4. Kết quả độ phủ (M19)", sub: "Đọc lại độ phủ sau HTTP 202", state: "pending" }
  ];
}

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
      ? `<div class="repair-note">${icon("wifiOff")}<span>Cần kết nối mạng để nhận hoặc từ chối chuyến bay (M17 không chạy ngoại tuyến).</span></div>`
      : "";
    const reassignedNote = m.reassigned
      ? `<div class="repair-note" data-tone="info">${icon("info")}<span>Chuyến bay được chuyển giao lại. Tài khoản này chỉ có quyền xác nhận nhận chuyến.</span></div>`
      : "";

    responseCard = `<section class="panel block" style="padding:16px">
      <div class="row-meta">
        <h2>Phản hồi chuyến bay (M17)</h2>
        ${chip(st)}
      </div>
      ${reassignedNote}
      ${offlineLock}
      <div>
        <span class="field-label">Thiết bị Drone hợp lệ (M32)</span>
        <button type="button" class="choice-option" data-action="pick-drone" ${state.offline ? "disabled" : ""}>
          <span>${selectedDrone ? esc(selectedDrone.displayName) : "Chọn Drone từ danh sách hợp lệ"}</span>
          ${icon("chevronDown")}
        </button>
      </div>
      <div class="${m.reassigned ? "" : "pair"}">
        ${m.reassigned ? "" : `<button type="button" class="plain" style="color:var(--danger)" data-action="open-decline" ${state.offline ? "disabled" : ""}>Từ chối</button>`}
        <button type="button" class="primary" data-action="accept-mission" ${state.offline || !selectedDrone ? "disabled" : ""}>Nhận chuyến</button>
      </div>
      ${!selectedDrone && !state.offline ? `<p class="hint">Chọn một thiết bị Drone hợp lệ trước khi bấm Nhận chuyến.</p>` : ""}
    </section>`;
  }

  const gapSummary = m.missingIntervals.length
    ? `<div class="repair-note" data-tone="danger">${icon("alert")}<div><strong>Thiếu độ phủ theo M19</strong><br>${m.missingIntervals.map(iv => `Dải ${esc(iv.stripId)}: ${fmtKm(iv.fromM)} – ${fmtKm(iv.toM)}`).join("<br>")}</div></div>`
    : (m.complete ? `<div class="repair-note" data-tone="success">${icon("check")}<span>Độ phủ toàn tuyến đạt yêu cầu (complete = true).</span></div>` : "");

  const declineInfo = m.state === "DECLINED" && m.declineReason
    ? `<div class="repair-note">${icon("info")}<div><strong>Lý do đã từ chối</strong><br>${esc(m.declineReason)}</div></div>`
    : "";

  const legsHtml = m.legs.map(leg => {
    const lst = LEG_STATUS[leg.state] || LEG_STATUS.PENDING;
    const legGaps = m.missingIntervals.filter(iv => iv.legId === leg.legId);
    const rowState = leg.state === "VERIFIED" ? "success" : leg.state === "NEEDS_SUPPLEMENT" ? "danger" : leg.state === "CHECKING" ? "info" : "warning";
    return `<button type="button" class="repair-row" data-state="${rowState}" data-action="open-leg" data-value="${esc(leg.legId)}" ${canRespond ? "disabled" : ""}>
      <span class="repair-symbol">${icon(lst.icon)}</span>
      <span class="repair-copy">
        <span class="row-meta"><strong>Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong>${chip(lst)}</span>
        <small>Dải ${esc(leg.stripId)} · ${leg.clip ? esc(leg.clip.fileName) : "Chưa có clip"}</small>
        ${leg.reason ? `<span class="repair-note" data-tone="danger">${icon("alert")}<span>${esc(leg.reason)}</span></span>` : ""}
        ${!leg.reason && legGaps.length ? `<span class="repair-note" data-tone="danger">${icon("alert")}<span>Thiếu đoạn ${legGaps.map(g => `${fmtKm(g.fromM)} – ${fmtKm(g.toM)}`).join(", ")}</span></span>` : ""}
      </span>
      ${icon("right")}
    </button>`;
  }).join("");

  byId("workspace").innerHTML = `<div class="screen-stack">
    <section class="panel repair-overview">
      <div class="repair-map">
        <div id="drone-map-mini" class="map-canvas" aria-label="Bản đồ tuyến ${esc(m.code)}"></div>
        <span class="repair-place">${icon("pin")}<span>${m.legs.length} chặng · ${m.lengthKm} km</span></span>
        <button type="button" class="repair-expand" data-action="open-full-map" aria-label="Mở rộng bản đồ">${icon("expand")}<span>Bản đồ</span></button>
      </div>
      <div class="repair-stats">
        <div class="row-meta">
          <span class="mono task-code">${esc(m.code)}</span>
          ${chip(st)}
        </div>
        <strong>${esc(m.title)}</strong>
        <p class="hint">${esc(m.routeLabel)} · Chỉ dẫn tới tuyến được giao</p>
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
        ${droneStepperHtml(missionStepperSteps(m, verifiedCount), "Tiến trình chuyến bay")}
        ${!canRespond && m.state !== "DECLINED" && m.state !== "CANCELLED"
          ? `<div class="pair">
               <button type="button" class="secondary-button" data-action="open-full-map">${icon("map")} Bản đồ</button>
               <button type="button" class="primary" data-action="open-directions">${icon("arrow")} Chỉ đường</button>
             </div>`
          : ""}
      </div>
    </section>

    ${responseCard}

    <div class="section-top repair-heading">
      <h2 id="legs-heading">Các chặng trên tuyến (${m.legs.length})</h2>
      ${!canRespond && m.state !== "DECLINED" ? `<button type="button" class="text-button" data-action="refresh-coverage">Đọc lại M19</button>` : ""}
    </div>
    ${canRespond ? `<p class="hint">Nhận chuyến bay trước để mở chi tiết và nộp clip từng chặng.</p>` : ""}
    <section class="panel repair-list" aria-labelledby="legs-heading">${legsHtml}</section>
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

  const isDeclinedOrCancelled = m.state === "DECLINED" || m.state === "CANCELLED";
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

  const stageHtml = `<section class="panel block" aria-live="polite">
      <div class="row-meta">
        <strong>Tiến trình tệp & độ phủ</strong>
        ${up ? `<span class="mono" style="font-size:var(--type-label)">${esc(up.stageLabel)}</span>` : chip(lst)}
      </div>
      ${up ? `<div class="stage-bar${up.percent === 100 ? " done" : ""}"><span style="width:${up.percent}%"></span></div>` : ""}
      ${droneStepperHtml(legStepperSteps(m, leg, up), "Tiến trình chặng")}
      ${up?.error ? `<div class="repair-note" data-tone="danger">${icon("alert")}<span>${esc(up.error)}</span></div>` : ""}
    </section>`;

  let ctaBlock = "";
  if (isDeclinedOrCancelled) {
    ctaBlock = `<div class="repair-note">${icon("lock")}<span>Chuyến bay đã ${m.state === "DECLINED" ? "từ chối" : "hủy"} · Không cho phép nộp clip (A49).</span></div>`;
  } else if (isLockedVerified) {
    ctaBlock = `<div class="repair-note" data-tone="success">${icon("check")}<span>Chặng ${leg.order} đã đạt độ phủ. Không còn quyền thay thế clip.</span></div>`;
  } else if (isChecking) {
    ctaBlock = `<div class="screen-stack">
      <div class="repair-note" data-tone="info">${icon("clock")}<span>M18 đã tiếp nhận (HTTP 202) · Đang kiểm tra clip trên máy chủ. Chưa đánh dấu hoàn tất trước kết quả M19.</span></div>
      <button type="button" class="primary" data-action="check-m19-result" ${state.offline ? "disabled" : ""}>Kiểm tra kết quả độ phủ (M19)</button>
    </div>`;
  } else if (isUnknown) {
    ctaBlock = `<div class="screen-stack">
      <div class="repair-note">${icon("alert")}<span>Chưa xác nhận được kết quả sau khi gửi (UNKNOWN_OUTCOME). Giữ nguyên khóa gửi cũ, tra cứu M19 trước khi phát lại.</span></div>
      <button type="button" class="primary" data-action="reconcile-unknown" ${state.offline ? "disabled" : ""}>Đối chiếu kết quả (M19)</button>
    </div>`;
  } else {
    const label = leg.clip ? "Chọn clip thay thế" : "Chọn clip cho chặng này";
    ctaBlock = `<div class="screen-stack">
      <button type="button" class="primary" data-action="open-clip-picker">${icon("upload")}<span>${label}</span></button>
      ${leg.state === "LOCAL_DRAFT" && !state.offline ? `<button type="button" class="secondary-button" data-action="retry-draft-leg">Tải bản nháp lên ngay</button>` : ""}
    </div>`;
  }

  byId("workspace").innerHTML = `<div class="screen-stack">
    <section class="panel repair-overview">
      <div class="repair-map">
        <div id="drone-map-leg" class="map-canvas" aria-label="Bản đồ chặng ${leg.order}"></div>
        <span class="repair-place">${icon("pin")}<span>Chặng ${leg.order} · Dải ${esc(leg.stripId)}</span></span>
        <button type="button" class="repair-expand" data-action="open-full-map" aria-label="Mở rộng bản đồ">${icon("expand")}<span>Bản đồ</span></button>
      </div>
      <div class="repair-stats">
        <div class="row-meta">
          <strong>${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong>
          ${chip(lst)}
        </div>
        ${gaps.length ? `<div class="repair-note" data-tone="danger">${icon("alert")}<span>Thiếu đoạn ${gaps.map(g => `${fmtKm(g.fromM)} – ${fmtKm(g.toM)} (${esc(g.stripId)})`).join(" · ")}</span></div>` : ""}
        ${leg.reason ? `<p class="hint" style="color:var(--secondary)">${esc(leg.reason)}</p>` : ""}
      </div>
    </section>

    <section class="screen-stack" aria-labelledby="current-clip-title">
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
  const { waypoints } = buildDroneGeoJson(m, null);
  const selectedWp = waypoints.find(w => w.id === state.selectedWaypointId) || waypoints[0] || null;
  const gapText = m.missingIntervals.length
    ? m.missingIntervals.map(iv => `Dải ${iv.stripId}: ${fmtKm(iv.fromM)} – ${fmtKm(iv.toM)}`).join(" · ")
    : "Không có khoảng thiếu độ phủ";

  const wpDetailHtml = selectedWp ? (() => {
    const [lon, lat] = selectedWp.coord;
    const latStr = lat.toFixed(6), lonStr = lon.toFixed(6);
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${latStr},${lonStr}&travelmode=driving`;
    return `<section class="panel block" aria-live="polite">
      <div class="row-meta">
        <strong>${selectedWp.index}. ${esc(selectedWp.defect)}</strong>
        ${chip({ title: `Chặng ${selectedWp.legOrder}`, tone: "info", icon: "pin" })}
      </div>
      <p class="hint">${esc(selectedWp.note)}</p>
      <div class="task-facts">
        <div class="line"><span>Lý trình</span><strong>${fmtKm(selectedWp.atM)}</strong></div>
        <div class="line"><span>Tọa độ GPS (WGS84)</span><strong class="mono">${latStr}, ${lonStr}</strong></div>
        <div class="line"><span>Sai số GPS báo cáo</span><strong>± ${selectedWp.accuracyM} m</strong></div>
      </div>
      <div class="pair">
        <button type="button" class="secondary-button" data-action="focus-route-all">${icon("map")} Toàn tuyến</button>
        <a class="primary" href="${gmapsUrl}" target="_blank" rel="noopener noreferrer">${icon("arrow")} Google Maps</a>
      </div>
    </section>`;
  })() : "";

  const wpListHtml = waypoints.length
    ? `<section class="panel repair-list" aria-label="Danh sách điểm phản ánh trên tuyến">
        ${waypoints.map(wp => {
          const [lon, lat] = wp.coord;
          const active = selectedWp?.id === wp.id;
          return `<button type="button" class="repair-row" data-state="${active ? "danger" : "warning"}" data-action="select-waypoint" data-value="${esc(wp.id)}">
            <span class="repair-symbol"><strong>${wp.index}</strong></span>
            <span class="repair-copy">
              <span class="row-meta"><strong>${esc(wp.defect)}</strong><span class="badge" data-tone="${active ? "danger" : "neutral"}">${fmtKm(wp.atM)}</span></span>
              <small class="mono">${lat.toFixed(6)}, ${lon.toFixed(6)} · Chặng ${wp.legOrder} (±${wp.accuracyM} m)</small>
            </span>
            ${icon("right")}
          </button>`;
        }).join("")}
      </section>`
    : `<section class="empty-state panel"><h3>Chưa có điểm phản ánh trên tuyến</h3><p>Tuyến khảo sát định kỳ này chưa có tọa độ lỗi người dùng báo lên.</p></section>`;

  byId("workspace").innerHTML = `<div class="screen-stack">
    <div class="map-full">
      <div id="drone-map-full" class="map-canvas" aria-label="Bản đồ tuyến và điểm phản ánh ${esc(m.code)}"></div>
      <span class="repair-place">${icon("map")}<span>${esc(m.code)} · ${waypoints.length} điểm GPS</span></span>
    </div>
    <div class="map-legend-drone">
      <span><i class="legend-ok"></i>Đạt</span>
      <span><i class="legend-pending"></i>Cần xử lý</span>
      <span><i class="legend-gap"></i>Thiếu độ phủ</span>
      <span><i class="legend-pin"></i>GPS điểm báo</span>
    </div>
    ${wpDetailHtml}
    <div class="section-top repair-heading">
      <h2>Điểm phản ánh trên tuyến (${waypoints.length})</h2>
      <button type="button" class="text-button" data-action="open-directions">Chỉ đường đầu tuyến</button>
    </div>
    ${wpListHtml}
    <p class="hint">Tọa độ điểm phản ánh ẩn danh (không PII người báo) là dữ liệu mô phỏng trên tuyến giao. Hợp đồng M16 R3 hiện chưa trả danh sách điểm phản ánh (BE_CONTRACT_GAP). ${esc(gapText)}.</p>
  </div>`;

  mountDroneMap("drone-map-full", m, null, true, wpId => {
    state.selectedWaypointId = wpId;
    renderFullMap();
  }, selectedWp?.id || null);
}

/* ---------- Screen: Sync (Crew 1b35a5a visual standard · Drone B3/B4 queue & standards) ---------- */

let droneGuideMissionId = "m-021-uuid";
let syncSimulatedError = false;
let previewPortrait = "";
let portraitSource = null;

const DRONE_GUIDE_TABS = ["Độ phủ dải", "Telemetry GPS", "Thay clip M18"];

function droneRoadSample(i) {
  const marks = [
    '<path d="m14 27 24-11 20 9-24 11Z" fill="var(--signal-bg)" stroke="var(--signal)" stroke-width="1.4"/><path d="m32 19 8-4 10 5-8 4Z" fill="var(--danger-bg)" stroke="var(--danger)" stroke-dasharray="2 2"/>',
    '<circle cx="36" cy="23" r="6" fill="var(--accent-surface)" stroke="var(--accent-ink)" stroke-width="1.6"/><circle cx="36" cy="23" r="2" fill="var(--accent-ink)"/><path d="M24 23h5m14 0h5M36 11v5m0 14v5" stroke="var(--accent-ink)" stroke-width="1.4"/>',
    '<rect x="22" y="15" width="28" height="16" rx="3" fill="var(--info-bg)" stroke="var(--info)" stroke-width="1.5"/><path d="m33 20 7 3-7 3Z" fill="var(--info)"/>'
  ];
  return `<svg class="road-sample" viewBox="0 0 72 48" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    <path d="M4 24 39 8l29 14v7L33 45 4 31Z" fill="var(--input)"/>
    <path d="M4 24 39 8l29 14-35 16Z" fill="var(--surface)" stroke="var(--input)"/>
    <path d="m11 24 29-13m-8 24 29-13" stroke="var(--muted)" stroke-width="1.4" stroke-dasharray="6 4"/>
    ${marks[i]}</svg>`;
}

function droneGuideContent(tabIdx) {
  if (tabIdx === 0) {
    return `<div class="policy-limits">
      <div>${icon("map")}<span><small>Độ phủ tuyến</small><b>Theo từng dải</b></span></div>
      <div>${icon("video")}<span><small>Khảo sát</small><b>4K RGB</b></span></div>
      <div>${icon("check")}<span><small>Kết luận</small><b>M19 complete</b></span></div>
      <div>${icon("pin")}<span><small>Dẫn đường</small><b>Tới tuyến giao</b></span></div>
    </div>
    <p class="hint">Không chia đều chiều dài tuyến và không kết luận đủ chỉ bằng số lượng clip. Nếu bề rộng yêu cầu nhiều dải, máy chủ kiểm từng dải (stripId).</p>
    <h3>Quy tắc ghép độ phủ (BE B6)</h3>
    <ul class="policy-checks">
      <li>Hợp các khoảng giao sau khi cắt theo từng đoạn và dải bay.</li>
      <li>Khi thay clip, loại bỏ độ phủ cũ của đúng chặng, không cộng chồng.</li>
      <li>Không tạo điểm tiếp cận (approach point) cho Drone.</li>
    </ul>`;
  }
  if (tabIdx === 1) {
    return `<div class="policy-limits single">
      <div>${icon("pin")}<span><small>Nguồn tọa độ</small><b>GPS nhúng hoặc .SRT</b></span></div>
    </div>
    <p class="hint">Tệp telemetry có thể null khi GPS nhúng trong video đạt yêu cầu. Không tự chạy suy luận độ phủ khi thiếu GPS khả dụng.</p>
    <h3>Kiểm tra trước khi nộp</h3>
    <ul class="policy-checks">
      <li>Giữ nguyên byte gốc video 4K RGB và tải qua M25 → M26 → PUT → M27.</li>
      <li>Chỉ nộp M18 sau khi M28/M29 xác nhận tệp đạt trạng thái VERIFIED.</li>
      <li>Không dùng luồng ảnh Reporter (M20) hoặc Crew (M30/M31).</li>
    </ul>`;
  }
  return `<div class="policy-limits single">
    <div>${icon("sync")}<span><small>Nộp bù chặng</small><b>M18 → 202 → M19</b></span></div>
  </div>
  <p class="hint">Khi thay clip một chặng, gửi đúng legId, geometryVersion và replacesClipId từ M19. Ba chặng còn lại được giữ nguyên.</p>
  <h3>Xử lý phản hồi & lỗi</h3>
  <ul class="policy-checks">
    <li>HTTP 202 chỉ hiện “Đang kiểm tra clip”, không báo hoàn tất trước M19.</li>
    <li>Lỗi stale_clip: tải lại chặng và xác nhận lại mã clip mới trước khi gửi.</li>
    <li>Timeout sau POST: giữ UNKNOWN_OUTCOME, đối chiếu M19 không gửi trùng.</li>
  </ul>`;
}

function openDroneGuideSheet(tabIdx = 0) {
  const activeList = state.missions.filter(m => ["ACCEPTED", "COVERAGE_GAP", "CHECKING"].includes(m.state));
  const m = activeList.find(x => x.missionId === droneGuideMissionId) || activeList[0] || state.missions[0];
  droneGuideMissionId = m.missionId;
  const options = activeList.map(row => `<option value="${esc(row.missionId)}" ${row.missionId === m.missionId ? "selected" : ""}>${esc(row.code)} · ${esc(row.routeLabel)}</option>`).join("");

  openSheet("Tiêu chuẩn bay & độ phủ", `<div class="policy-sheet">
    ${activeList.length ? `<select id="drone-guide-mission" aria-label="Chọn chuyến bay">${options}</select>` : `<strong class="fixed-policy">${esc(m.code)} · ${esc(m.routeLabel)}</strong>`}
    <div class="policy-meta"><span class="badge" data-tone="neutral">${esc(m.geometryVersion)}</span>
      <span>${icon("map")}${m.legs.length} chặng · ${m.lengthKm} km</span></div>
    <div class="rule-tabs" role="group" aria-label="Nhóm tiêu chuẩn">
      ${DRONE_GUIDE_TABS.map((lbl, i) => `<button type="button" class="rule-tab" data-action="drone-guide-tab" data-value="${i}" aria-pressed="${i === tabIdx}">${lbl}</button>`).join("")}
    </div>
    <div id="drone-guide-body">${droneGuideContent(tabIdx)}</div>
    <p class="hint">Đối chiếu hợp đồng B3/B4 (M15–M19, M25–M29, M32). Không áp dụng quy tắc Crew.</p>
  </div>`);

  byId("drone-guide-mission")?.addEventListener("change", ev => {
    droneGuideMissionId = ev.target.value;
    if (state.screen === "sync") renderSync();
  });
}

function renderSync() {
  const items = queueItems();
  const pending = items.filter(i => i.leg.state === "LOCAL_DRAFT" || i.leg.state === "CHECKING" || i.leg.state === "UNKNOWN_OUTCOME");
  const unfinished = state.missions.filter(m => m.state === "COVERAGE_GAP" || m.state === "ACCEPTED" || m.state === "CHECKING");
  const hasError = syncSimulatedError || pending.some(i => i.leg.state === "UNKNOWN_OUTCOME" || i.upload?.error);
  const tone = hasError ? "danger" : state.offline ? "warning" : pending.length ? "pending" : "success";
  const title = hasError ? "Gửi chưa thành công" : pending.length ? `${pending.length} chặng chờ xử lý` : "Hàng đợi trống";
  const note = hasError
    ? "Các tệp và khóa gửi vẫn giữ trên máy. Mở hàng đợi để đối chiếu M19 hoặc thử lại."
    : state.offline
      ? (pending.length ? "Các clip nháp sẽ chờ đến khi có kết nối mạng." : "Bạn vẫn có thể xem tuyến đã tải và lưu nháp clip trên máy.")
      : pending.length
        ? "Tách riêng trạng thái tải tệp (M25–M29), tiếp nhận clip (202) và kết quả độ phủ (M19)."
        : "Chọn chặng cần nộp trong Khảo sát để tải video 4K RGB vào hàng đợi.";

  const guideMission = state.missions.find(m => m.missionId === droneGuideMissionId) || unfinished[0] || state.missions[0];

  const entry = (sym, name, sub, action, count) =>
    `<button type="button" class="item sync-entry" data-action="${action}">
      <span class="glyph">${icon(sym)}</span>
      <span class="grow"><b>${name}</b><small>${sub}</small></span>
      <span class="local-count">${count}</span>${icon("right")}
    </button>`;

  byId("sync").innerHTML = `
    <section class="panel sync-overview">
      <div class="sync-intro" data-tone="${tone}" role="status">
        <span class="sync-emblem">${icon(hasError ? "alert" : state.offline ? "offline" : pending.length ? "cloudUp" : "cloudDone")}</span>
        <div>
          <span class="badge" data-tone="${state.offline ? "warning" : "success"}">${icon(state.offline ? "offline" : "wifi")}${state.offline ? "Ngoại tuyến" : "Có mạng"}</span>
          <h2>${title}</h2>
        </div>
      </div>
      <p class="hint">${note}</p>
      ${entry("inbox", "Hàng đợi clip", pending.length ? `${pending.length} chặng · M25–M29 / M18` : "Tệp video và clip đã chọn", "sync-queue", pending.length)}
      ${entry("pencil", "Chuyến đang dở", unfinished.length ? `${unfinished[0].code} · ${unfinished[0].legs.filter(l => l.state === "VERIFIED").length}/${unfinished[0].legs.length} chặng đạt` : "Chặng chưa nộp hoặc thiếu độ phủ", "sync-drafts", unfinished.length)}
    </section>

    <section class="panel policy-preview">
      <button type="button" class="policy-open" data-action="drone-guide" data-value="0">
        ${icon("book")}<strong>Tiêu chuẩn bay & độ phủ</strong>${icon("right")}
      </button>
      <div class="policy-context"><b class="mono">${esc(guideMission.code)}</b><span>·</span>${esc(guideMission.routeLabel)}</div>
      <div class="rule-shortcuts">
        ${DRONE_GUIDE_TABS.map((name, i) => `<button type="button" class="rule-shortcut" data-action="drone-guide" data-value="${i}">${droneRoadSample(i)}${name}</button>`).join("")}
      </div>
      <small class="offline-note">${icon("saved")}Có thể tra cứu khi mất mạng</small>
    </section>

    <div class="sync-tools">
      <button type="button" class="plain" data-action="sync-demo">${icon("flask")}Thử trạng thái đồng bộ</button>
      <p class="hint">Bản mẫu lưu tạm trên máy đến khi tải lại trang.</p>
    </div>`;
}

/* ---------- Screen: Profile (Crew 1b35a5a visual standard · Drone Operator account) ---------- */

function droneProfileLandscape() {
  return `<svg class="profile-cover" viewBox="0 0 360 106" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="drone-sky" x2="0" y2="1"><stop stop-color="var(--sky)"/><stop offset="1" stop-color="var(--horizon)"/></linearGradient>
      <g id="drone-tree"><path d="M-1 0v-9h2v9" fill="var(--pines)"/><path d="M0-26-5-15h2l-5 9H8l-5-9h2Z" fill="var(--pines)"/></g>
      <g id="drone-post"><path d="M0 0v-9h3v9" fill="#fff4dc"/><path d="M0-7h3v3H0z" fill="#e35c1c"/></g>
    </defs>
    <path fill="url(#drone-sky)" d="M0 0h360v106H0z"/>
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
    <g transform="translate(152 14) scale(.75)">
      <path d="M8 10h24M4 8h10M26 8h10" stroke="var(--pines)" stroke-width="2" stroke-linecap="round"/>
      <rect x="14" y="9" width="12" height="5" rx="2.5" fill="var(--accent)"/>
      <path d="M16 14 8 28h24l-8-14Z" fill="var(--sun)" opacity=".28"/>
    </g>
    <g><use href="#drone-tree" transform="translate(13 79) scale(1.8)"/><use href="#drone-tree" transform="translate(32 76) scale(1.3)"/>
    <use href="#drone-tree" transform="translate(108 73) scale(.75)"/><use href="#drone-tree" transform="translate(120 76) scale(1.1)"/>
    <use href="#drone-tree" transform="translate(303 70) scale(.75)"/><use href="#drone-tree" transform="translate(322 76) scale(1.25)"/><use href="#drone-tree" transform="translate(343 81) scale(2.05)"/></g>
    <use href="#drone-post" transform="translate(148 103) scale(1.6)"/><use href="#drone-post" transform="translate(178 88) scale(.92)"/>
    <use href="#drone-post" transform="translate(286 101) scale(1.4)"/><use href="#drone-post" transform="translate(270 86) scale(.85)"/>
  </svg>`;
}

function defaultDronePortrait() {
  return `<svg class="crew-portrait" viewBox="0 0 96 96" aria-hidden="true">
    <circle cx="48" cy="48" r="48" fill="#ffe0b9"/>
    <path d="M9 100q2-24 29-29h20q25 4 29 29" fill="#2b3440"/>
    <path d="m37 71-11 5-9 23h23zm22 0 11 5 9 23H56" fill="#f47524"/>
    <path d="M31 75 28 97m37-22 3 22" stroke="#fff1b1" stroke-width="4.5"/>
    <path d="M39 60h18v14l-9 8-9-8" fill="#e89b62"/>
    <path d="m23 36 2 21 9 4h28l9-5 2-22Z" fill="#362620"/>
    <path d="M30 48q-10-6-7 5 1 6 8 6m35-11q10-6 7 5-1 6-8 6" fill="#e99c65"/>
    <path d="M28 38h40v13c0 12-11 21-20 21S28 63 28 51Z" fill="#ffbd80"/>
    <path fill="#38251f" d="M27 36q3-15 21-15t21 15v8l-5-4-4-5-24 1-9 8Z"/>
    <rect x="31" y="45" width="14" height="9" rx="4" fill="#2b3440" opacity=".88"/>
    <rect x="51" y="45" width="14" height="9" rx="4" fill="#2b3440" opacity=".88"/>
    <path d="M45 49h6" stroke="#2b3440" stroke-width="2.5"/>
    <path d="M43 61q5 4 10 0" stroke="#8b3d24" fill="none" stroke-linecap="round" stroke-width="2"/>
  </svg>`;
}

function portraitContent() {
  return previewPortrait ? `<img alt="Ảnh đại diện" src="${previewPortrait}">` : defaultDronePortrait();
}

const PROFILE_BUCKETS = [
  { title: "Chờ nhận", symbol: "inbox", states: ["ASSIGNED", "REASSIGNED"] },
  { title: "Cần làm", symbol: "drone", states: ["ACCEPTED", "COVERAGE_GAP", "CHECKING"] },
  { title: "Hoàn thành", symbol: "checkCircle", states: ["COMPLETED"] }
];

function renderProfile() {
  const u = state.profile;
  const dark = document.documentElement.dataset.theme === "dark";
  const qCount = queueItems().length;
  const stats = PROFILE_BUCKETS.map((g, i) => {
    const count = ["loading", "error", "forbidden"].includes(state.scenario)
      ? "–"
      : state.missions.filter(m => g.states.includes(m.state)).length;
    return `<button type="button" class="profile-stat" data-action="profile-bucket" data-value="${i}"><span>${icon(g.symbol)}<b>${count}</b></span>${g.title}</button>`;
  }).join("");

  const phoneText = u.phone ? esc(u.phone) : "Thêm số điện thoại";
  const verified = u.phoneNumberConfirmed ? "Đã xác minh" : "Chưa xác minh";

  byId("profile").innerHTML = `
    <section class="panel profile-hero">
      ${droneProfileLandscape()}
      <div class="profile-controls">
        <button type="button" class="profile-avatar" data-action="portrait" aria-label="Xem và chỉnh sửa ảnh đại diện">
          ${portraitContent()}<span>${icon("camera")}</span>
        </button>
        <button type="button" class="edit-account" data-action="edit-profile">${icon("pencil")}Sửa hồ sơ</button>
      </div>
      <div class="profile-name">
        <h2>${esc(u.fullName)}</h2>
        <div>
          <span>${esc(u.roleLabel)}</span>
          <span class="profile-status">${u.status === "ACTIVE" ? "Đang hoạt động" : esc(u.status)}</span>
        </div>
      </div>
      <div class="profile-stats" role="group" aria-label="Chuyến bay của tôi">${stats}</div>
    </section>

    <section class="panel profile-info" aria-label="Thông tin cá nhân">
      <div class="contact-row"><span class="glyph">${icon("person")}</span><div><small>Tên đăng nhập</small><b>${esc(u.username)}</b></div></div>
      <div class="contact-row"><span class="glyph">${icon("mail")}</span><div><small>Email đăng nhập</small><b>${esc(u.email)}</b></div></div>
      <button type="button" class="contact-row${u.phone ? "" : " missing-phone"}" data-action="profile-phone">
        <span class="glyph">${icon("phone")}</span>
        <span class="grow"><small>${u.phone ? "Điện thoại · " + verified : "Điện thoại"}</small><b>${phoneText}</b></span>
        ${icon(u.phone ? "right" : "plus")}
      </button>
    </section>

    <section class="panel profile-settings" aria-label="Tùy chọn">
      <button type="button" class="item" id="profile-theme" role="switch" aria-checked="${dark}" data-action="toggle-theme-switch">
        <span class="glyph">${icon("moon")}</span>
        <span class="grow"><b>Chế độ tối</b></span>
        <span class="theme-switch"></span>
      </button>
      <button type="button" class="item" data-action="nav" data-value="sync">
        <span class="glyph">${icon("sync")}</span>
        <span class="grow"><b>Đồng bộ</b></span>
        <small>${qCount ? qCount + " chờ xử lý" : "Hàng đợi trống"}</small>
        ${icon("right")}
      </button>
    </section>`;
}

function openPortraitSheet() {
  openSheet("Ảnh đại diện", `<div class="portrait-editor">
    <div class="portrait-large">${portraitContent()}</div>
    <p class="hint">Ảnh chỉ hiển thị trong bản mẫu đến khi tải lại trang.</p>
    <input id="portrait-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
    <small id="portrait-message" role="status" hidden></small>
    <button type="button" class="primary" data-action="portrait-pick">${icon("portrait")}${previewPortrait ? "Chọn ảnh khác" : "Chọn ảnh từ máy"}</button>
    ${previewPortrait ? `<button type="button" data-action="portrait-adjust">${icon("pencil")}Căn chỉnh ảnh</button><button type="button" class="plain" data-action="portrait-remove">Gỡ ảnh đại diện</button>` : ""}
    <small>JPG, PNG hoặc WebP</small>
  </div>`);
  const input = byId("portrait-file");
  const msg = byId("portrait-message");
  input.onchange = async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    msg.hidden = false;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      msg.textContent = "Chọn tệp JPG, PNG hoặc WebP.";
      return;
    }
    msg.textContent = "Đang mở ảnh…";
    try { await cropDronePortrait({ file }, input); }
    catch { msg.textContent = "Không đọc được ảnh. Hãy chọn ảnh khác."; }
  };
}

async function cropDronePortrait(source, origin) {
  const photo = new Image();
  const url = URL.createObjectURL(source.file);
  try { photo.src = url; await photo.decode(); }
  finally { URL.revokeObjectURL(url); }
  if (!sheet.open || !origin.isConnected) return;
  openSheet("Căn chỉnh ảnh", `<div class="portrait-editor">
    <canvas id="portrait-crop" width="512" height="512" tabindex="0" aria-label="Kéo ảnh hoặc dùng phím mũi tên để căn chỉnh"></canvas>
    <p class="hint">Kéo ảnh để căn vào khung tròn.</p>
    <div class="portrait-tools">
      <input id="portrait-zoom" aria-label="Phóng to ảnh" type="range" min="1" max="4" step="0.05" value="1">
      <button type="button" class="secondary-button" data-action="portrait-rotate" aria-label="Xoay ảnh 90 độ">${icon("refresh")}</button>
    </div>
    <div class="pair">
      <button type="button" data-action="portrait">Quay lại</button>
      <button type="button" class="primary" data-action="portrait-save">Dùng ảnh</button>
    </div>
  </div>`);
  const canvas = byId("portrait-crop");
  const ctx = canvas.getContext("2d");
  const zoom = byId("portrait-zoom");
  const size = canvas.width, half = size / 2;
  let { x = 0, y = 0, turn = 0 } = source, drag = null;
  zoom.value = source.zoom || 1;
  function draw() {
    const scale = size / Math.min(photo.width, photo.height) * Number(zoom.value);
    const bound = (v, dim) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, (dim * scale - size) / 2));
    x = bound(x, turn % 2 ? photo.height : photo.width);
    y = bound(y, turn % 2 ? photo.width : photo.height);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(half + x, half + y);
    ctx.rotate(turn * Math.PI / 2);
    ctx.scale(scale, scale);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
    ctx.restore();
  }
  draw();
  zoom.oninput = draw;
  canvas.onpointerdown = ev => { canvas.setPointerCapture(ev.pointerId); drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onpointermove = ev => {
    if (drag?.id !== ev.pointerId) return;
    x += (ev.clientX - drag.x) * size / canvas.clientWidth;
    y += (ev.clientY - drag.y) * size / canvas.clientWidth;
    drag.x = ev.clientX; drag.y = ev.clientY; draw();
  };
  canvas.onkeydown = ev => {
    const delta = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[ev.key];
    if (!delta) return;
    ev.preventDefault(); x += delta[0]; y += delta[1]; draw();
  };
  sheet.querySelector('[data-action="portrait-rotate"]').onclick = () => { turn = (turn + 1) % 4; x = y = 0; draw(); };
  sheet.querySelector('[data-action="portrait-save"]').onclick = () => {
    previewPortrait = canvas.toDataURL("image/png");
    portraitSource = { file: source.file, x, y, turn, zoom: zoom.value };
    closeSheet();
    showToast("Đã đổi ảnh đại diện trong bản mẫu.");
    render();
  };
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
    <button type="button" class="choice-option" data-action="select-sample-clip" data-value="${esc(c.id)}" aria-selected="${idx === 0}">
      <span class="grow">
        <strong style="display:block">${esc(c.fileName)}</strong>
        <small>${c.sizeMb} MB · ${c.duration} · ${esc(c.note)}</small>
      </span>
      <span class="check-mark">${icon("check")}</span>
    </button>`).join("");

  openSheet(replaces ? "Đối chiếu clip thay thế" : "Đối chiếu clip chặng", `
    <div class="panel block" style="background:var(--surface-subtle)">
      <div class="line"><span>Chặng mục tiêu</span><strong>Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong></div>
      <div class="line"><span>Dải bay (stripId)</span><strong class="mono">${esc(leg.stripId)}</strong></div>
      <div class="line"><span>Phiên bản tuyến</span><strong class="mono">${esc(m.geometryVersion)}</strong></div>
      ${replaces ? `<div class="line"><span>Thay thế clip</span><strong class="mono">${esc(replaces)}</strong></div>` : ""}
    </div>
    <h3>Chọn tệp video 4K RGB mẫu</h3>
    <div class="screen-stack" id="clip-choice-list">${options}</div>
    ${state.offline
      ? `<div class="repair-note">${icon("wifiOff")}<span>Đang mất mạng · Tệp sẽ lưu nháp trên máy theo đúng chặng ${leg.order} và chưa gửi lên máy chủ.</span></div>
         <button type="button" class="primary" data-action="confirm-clip-upload" data-clip="${esc(SAMPLE_CLIPS[0].id)}">Lưu nháp trên thiết bị</button>`
      : `<p class="hint">Clip cũ được giữ nguyên tới khi M19 xác nhận độ phủ. Không ảnh hưởng các chặng còn lại.</p>
         <button type="button" class="primary" data-action="confirm-clip-upload" data-clip="${esc(SAMPLE_CLIPS[0].id)}">Xác nhận tải và nộp clip</button>`}`);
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
  openSheet("Kết quả đọc lại M19", `
    <p class="hint">Chọn kết quả máy chủ trả về cho <strong>Chặng ${leg.order} (${esc(m.code)})</strong> khi gọi M19 (BE B6):</p>
    <button type="button" class="primary" data-action="resolve-m19-ok">Đạt độ phủ (complete = true)</button>
    <button type="button" class="secondary-button" data-action="resolve-m19-stale">Lỗi stale_clip (clip đã đổi)</button>
    <button type="button" class="secondary-button" data-action="resolve-m19-gps">GPS đứt / thiếu telemetry</button>
    <button type="button" class="secondary-button" data-action="resolve-m19-strip">Khác dải bay (strip mismatch)</button>
    <button type="button" class="secondary-button" data-action="resolve-m19-gap">Vẫn còn thiếu độ phủ (50 m)</button>`);
}

function openScenariosSheet() {
  const isLarge = document.documentElement.dataset.fontScale === "150";
  const sc = [
    ["ready", "Danh sách đầy đủ"],
    ["loading", "Đang tải lần đầu"],
    ["empty", "Danh sách trống"],
    ["error", "Lỗi tải danh sách"],
    ["forbidden", "Không có quyền (403)"]
  ];
  openSheet("Dữ liệu minh họa", `
    <p class="hint">Chỉ thay đổi trạng thái bản mẫu trên máy. Không gọi API thật.</p>
    <div class="scenario-options">
      ${sc.map(([k, lbl]) => `<button type="button" class="secondary-button" data-action="set-scenario" data-value="${k}" aria-pressed="${state.scenario === k}">${lbl}</button>`).join("")}
    </div>
    <h3>Hiển thị & mạng</h3>
    <div class="pair">
      <button type="button" class="secondary-button" data-action="set-font" data-value="${isLarge ? "100" : "150"}">Cỡ chữ ${isLarge ? "100%" : "150%"}</button>
      <button type="button" class="secondary-button" data-action="toggle-offline">${state.offline ? "Bật mạng" : "Thử mất mạng"}</button>
    </div>
    <div class="pair">
      <button type="button" class="secondary-button" data-action="toggle-webgl">${state.simulateWebGLError ? "Bật WebGL" : "Lỗi WebGL"}</button>
      <button type="button" class="plain" data-action="reset-all">Đặt lại mẫu</button>
    </div>`);
}

function openScreenPickerSheet() {
  const groups = [
    ["Tổng quan", [
      ["Trang chủ", "jump-screen", "home"],
      ["Khảo sát", "jump-screen", "missions"],
      ["Chờ nhận", "open-waiting-sheet", ""],
      ["Thông báo", "notices", ""]
    ]],
    ["Chuyến bay", [
      ["Chi tiết chuyến", "jump-mission", "m-021-uuid"],
      ["Nhận / từ chối", "jump-mission", "m-025-uuid"],
      ["Chuyến giao lại", "jump-mission", "m-028-uuid"],
      ["Bản đồ tuyến", "jump-map", "m-021-uuid"]
    ]],
    ["Chặng & Clip", [
      ["Chi tiết chặng", "jump-leg", "m-021-uuid|leg-021-3"],
      ["Thay clip M18", "jump-clip-picker", "m-021-uuid|leg-021-3"],
      ["Đọc lại M19", "jump-m19", "m-021-uuid|leg-021-3"],
      ["Tiêu chuẩn bay", "drone-guide", "0"]
    ]],
    ["Thiết bị", [
      ["Đồng bộ", "jump-screen", "sync"],
      ["Hàng đợi clip", "sync-queue", ""],
      ["Hồ sơ", "jump-screen", "profile"],
      ["Sửa hồ sơ", "edit-profile", ""]
    ]]
  ];
  openSheet("Màn hình Drone", `
    <p class="hint">16 mục minh họa · Tải lại để bắt đầu lại.</p>
    <div class="pair">
      <button type="button" class="secondary-button" data-action="open-scenarios">${icon("flask")} Dữ liệu</button>
      <button type="button" class="secondary-button" data-action="toggle-theme-switch">${icon("moon")} Sáng / tối</button>
    </div>
    ${groups.map(([title, items]) => `<h3>${title}</h3><div class="choices">${items.map(([lbl, act, val]) =>
      `<button type="button" class="choice" data-action="${act}" data-value="${esc(val)}">${lbl}</button>`
    ).join("")}</div>`).join("")}`);
}

/* ---------- Event Delegation ---------- */

document.addEventListener("click", e => {
  const btn = e.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  const act = btn.dataset.action;
  const val = btn.dataset.value;

  if (act === "close-sheet") { closeSheet(); return; }
  if (act === "screen-picker") { openScreenPickerSheet(); return; }
  if (act === "open-scenarios") { openScenariosSheet(); return; }
  if (act === "notices") {
    openSheet("Thông báo", `
      <div class="repair-note" data-tone="danger">${icon("alert")}<div><strong>DRN-021 · Thiếu độ phủ Chặng 3</strong><br>Cần nộp bù đoạn Km7+200 – Km7+450 (dải S1-R).</div></div>
      <div class="repair-note">${icon("inbox")}<div><strong>DRN-028 · Chuyến chuyển giao lại</strong><br>Cần xác nhận nhận chuyến trước 21:00 hôm nay.</div></div>`, btn);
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
  if (act === "clear-filters") {
    state.filters = { group: "active", status: "all", coverage: "all", search: "" };
    if (sheet.open) closeSheet();
    render();
    return;
  }
  if (act === "refresh-missions") { showToast("Đã làm mới danh sách chuyến bay (M15)."); render(); return; }
  if (act === "reset-scenario") { state.scenario = "ready"; render(); return; }
  if (act === "open-waiting-sheet") {
    const list = waitingMissions();
    openSheet("Nhận chuyến", list.length
      ? `<p class="hint">Sắp xếp theo hạn hoàn thành gần nhất. Chọn một chuyến để xem tuyến và phản hồi (M32 → M17).</p>` +
        list.map((m, i) => {
          const dueStr = m.dueAt
            ? `Hạn ${fmtTime.format(m.dueAt)} · ${m.dueDay === TODAY ? "Hôm nay" : shortDate(m.dueDay)}`
            : "Chưa có hạn";
          const assignedStr = `Giao ${fmtTime.format(m.assignedAt)} · ${vnDay(m.assignedAt) === TODAY ? "Hôm nay" : shortDate(vnDay(m.assignedAt))}`;
          return `<button type="button" class="task-choice${i === 0 ? " first-choice" : ""}" data-action="jump-mission" data-value="${esc(m.missionId)}">
            <span class="row-meta"><strong class="task-code mono">${esc(m.code)}</strong>${chip(MISSION_STATUS[m.state])}</span>
            <strong>${esc(m.title)}</strong>
            <span class="choice-place">${esc(m.routeLabel)} · ${m.legs.length} chặng</span>
            <span class="row-meta choice-meta"><span>${icon("clock")}${dueStr} · ${assignedStr}</span>${icon("right")}</span>
          </button>`;
        }).join("") +
        `<button type="button" class="plain" data-action="toggle-offline">${state.offline ? "Bật mạng mô phỏng" : "Thử mất mạng"}</button>`
      : `<p class="hint">Hiện không có chuyến bay chờ tiếp nhận.</p><button type="button" class="secondary-button" data-action="jump-screen" data-value="missions">Xem danh sách Khảo sát</button>`, btn);
    return;
  }
  if (act === "open-filters") {
    const statusOpts = [["all", "Tất cả tiếp nhận"], ["waiting", "Chờ tiếp nhận"], ["gap", "Cần nộp bù"], ["accepted", "Đang thực hiện"]];
    const covOpts = [["all", "Tất cả độ phủ"], ["missing", "Còn thiếu độ phủ"], ["complete", "Đạt đủ độ phủ"]];
    openSheet("Bộ lọc", `<form id="filter-form">
      <label class="sheet-field">Tiếp nhận
        <select name="status">
          ${statusOpts.map(([k, lbl]) => `<option value="${k}"${state.filters.status === k ? " selected" : ""}>${lbl}</option>`).join("")}
        </select>
      </label>
      <label class="sheet-field">Độ phủ (M19)
        <select name="coverage">
          ${covOpts.map(([k, lbl]) => `<option value="${k}"${state.filters.coverage === k ? " selected" : ""}>${lbl}</option>`).join("")}
        </select>
      </label>
      <div class="sheet-actions">
        <button class="sheet-button primary" type="submit">Áp dụng</button>
        <button type="button" class="sheet-button" data-action="clear-filters">Đặt lại</button>
      </div>
    </form>`, btn);
    byId("filter-form")?.addEventListener("submit", ev => {
      ev.preventDefault();
      const f = ev.target;
      state.filters.status = f.elements.status.value;
      state.filters.coverage = f.elements.coverage.value;
      if (state.filters.status === "waiting" || state.filters.status === "gap") state.filters.group = "active";
      closeSheet();
      render();
      showToast("Đã áp dụng bộ lọc.");
    });
    return;
  }
  if (act === "apply-filter-status") { state.filters.status = val; closeSheet(); render(); return; }
  if (act === "apply-filter-cov") { state.filters.coverage = val; closeSheet(); render(); return; }

  /* Open mission / leg / map */
  if (act === "open-mission") {
    if (sheet.open) closeSheet();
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
    if (sheet.open) closeSheet();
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
    state.selectedWaypointId = null;
    state.screen = "map";
    window.scrollTo(0, 0);
    render();
    return;
  }
  if (act === "select-waypoint") {
    state.selectedWaypointId = val;
    renderFullMap();
    return;
  }
  if (act === "focus-route-all") {
    state.selectedWaypointId = null;
    renderFullMap();
    return;
  }
  if (act === "open-directions") {
    const m = missionById(state.missionId);
    const pts = routePolylineForMission(m);
    const [lon, lat] = pts[0];
    const latStr = lat.toFixed(6);
    const lonStr = lon.toFixed(6);
    const startKm = m.legs[0] ? fmtKm(m.legs[0].fromM) : "Km0";
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${latStr},${lonStr}&travelmode=driving`;
    openSheet("Chỉ đường đến tuyến", `
      <div class="panel block" style="background:var(--surface-subtle)">
        <div class="line"><span>Chuyến bay</span><strong class="mono">${esc(m.code)}</strong></div>
        <div class="line"><span>Tuyến được giao</span><strong>${esc(m.routeLabel)}</strong></div>
        <div class="line"><span>Điểm đến</span><strong>Đầu tuyến (${startKm})</strong></div>
        <div class="line"><span>Tọa độ (WGS84)</span><strong class="mono">${latStr}, ${lonStr}</strong></div>
      </div>
      <p class="hint">Dẫn đường trực tiếp tới tuyến được giao, không tạo điểm tiếp cận Drone. Tọa độ mẫu thuộc khu vực ĐH.05, Bình Chánh.</p>
      <a class="primary" href="${gmapsUrl}" target="_blank" rel="noopener noreferrer">${icon("arrow")} Mở Google Maps dẫn đường</a>
      <button type="button" class="secondary-button" data-action="close-sheet">Đóng</button>`, btn);
    return;
  }

  /* M32 & M17 accept / decline */
  if (act === "pick-drone") {
    const m = missionById(state.missionId);
    const cur = state.selectedDroneByMission[m.missionId] || "";
    openSheet("Chọn Drone hợp lệ (M32)", `<div class="screen-stack">
      ${ELIGIBLE_DRONES.map(d => `<button type="button" class="choice-option" data-action="choose-drone" data-value="${esc(d.droneId)}" aria-selected="${cur === d.droneId}">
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
    openSheet(`Từ chối chuyến ${m.code}`, `
      <p class="hint">Vui lòng nêu rõ lý do kỹ thuật hoặc thời tiết không thể thực hiện chuyến bay.</p>
      <label class="sheet-field">Lý do từ chối
        <textarea id="decline-reason-input" aria-describedby="decline-err" placeholder="Ví dụ: Gió giật mạnh vượt ngưỡng an toàn bay..."></textarea>
      </label>
      <small id="decline-err" class="field-warning" role="alert" hidden></small>
      <div class="pair">
        <button type="button" class="secondary-button" data-action="close-sheet">Hủy</button>
        <button type="button" class="danger-button" data-action="confirm-decline">Xác nhận từ chối</button>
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
    openSheet(`Clip chặng ${leg.order}`, `<div class="screen-stack">
      <div class="panel" style="padding:14px;background:var(--surface-subtle)">
        <div class="line"><span>Tệp video</span><strong style="overflow-wrap:anywhere">${esc(leg.clip.fileName)}</strong></div>
        <div class="line"><span>Mã clip (clipId)</span><strong class="mono">${esc(leg.clip.clipId)}</strong></div>
        <div class="line"><span>Dung lượng / Thời lượng</span><strong>${leg.clip.sizeMb} MB · ${leg.clip.duration}</strong></div>
        <div class="line"><span>Telemetry GPS</span><strong>${esc(leg.clip.gpsMode)}</strong></div>
        <div class="line"><span>Thời điểm tải</span><strong>${fmtTimed(leg.clip.uploadedAt)}</strong></div>
      </div>
      <p class="hint">Video 4K RGB mẫu không phát trực tiếp trong bản xem trước tĩnh.</p>
      <button type="button" class="primary" data-action="close-sheet">Đóng</button>
    </div>`, btn);
    return;
  }
  if (act === "open-clip-picker") { openClipPickerSheet(); return; }
  if (act === "select-sample-clip") {
    byId("clip-choice-list")?.querySelectorAll(".choice-option").forEach(el => {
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
  if (act === "resolve-m19-gps") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    leg.state = "NEEDS_SUPPLEMENT";
    leg.reason = "Thiếu dữ liệu GPS/telemetry khả dụng trong clip mới. Không thể suy luận độ phủ theo quy tắc BE B6.";
    delete state.pendingUploadByLeg[leg.legId];
    closeSheet();
    showToast(`Chặng ${leg.order} bị từ chối do thiếu GPS/telemetry.`);
    render();
    return;
  }
  if (act === "resolve-m19-strip") {
    const m = missionById(state.missionId);
    const leg = legById(m, state.legId);
    leg.state = "NEEDS_SUPPLEMENT";
    leg.reason = `Clip nộp lên không khớp dải bay ${leg.stripId} được giao cho Chặng ${leg.order}.`;
    delete state.pendingUploadByLeg[leg.legId];
    closeSheet();
    showToast(`Chặng ${leg.order} lệch dải bay ${leg.stripId}.`);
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

  /* Sync sheets & actions */
  if (act === "sync-queue") {
    const items = queueItems();
    openSheet("Hàng đợi clip", items.length
      ? `<div class="screen-stack">${items.map(({ mission, leg, upload }) => {
          const lst = LEG_STATUS[leg.state] || LEG_STATUS.PENDING;
          return `<button type="button" class="task-choice" data-action="open-mission-leg" data-mission="${esc(mission.missionId)}" data-leg="${esc(leg.legId)}">
            <div class="row-meta">
              <span class="mono task-code">${esc(mission.code)}</span>${chip(lst)}
            </div>
            <strong>Chặng ${leg.order} · ${fmtKm(leg.fromM)} → ${fmtKm(leg.toM)}</strong>
            <span class="choice-place">${esc(upload?.clip?.fileName || leg.clip?.fileName || "Clip thay thế")}</span>
          </button>`;
        }).join("")}</div>`
      : `<div class="sync-empty"><span class="glyph">${icon("inbox")}</span><h3>Hàng đợi trống</h3><p class="hint">Chọn chặng cần nộp trong Khảo sát để đưa clip vào hàng đợi.</p></div>
         <button type="button" class="secondary-button" data-action="jump-screen" data-value="missions">Xem danh sách Khảo sát</button>`, btn);
    return;
  }
  if (act === "sync-drafts") {
    const unfinished = state.missions.filter(m => m.state === "COVERAGE_GAP" || m.state === "ACCEPTED" || m.state === "CHECKING");
    openSheet("Chuyến đang dở", unfinished.length
      ? missionListHtml(unfinished)
      : `<div class="sync-empty"><span class="glyph">${icon("pencil")}</span><h3>Không có chuyến đang dở</h3><p class="hint">Tất cả chuyến đã nhận đều đã đạt độ phủ.</p></div>`, btn);
    return;
  }
  if (act === "drone-guide") { openDroneGuideSheet(Number(val) || 0); return; }
  if (act === "drone-guide-tab") {
    sheet.querySelectorAll(".rule-tab").forEach(t => t.setAttribute("aria-pressed", String(t === btn)));
    const body = byId("drone-guide-body");
    if (body) body.innerHTML = droneGuideContent(Number(val) || 0);
    return;
  }
  if (act === "sync-demo") {
    openSheet("Thử trạng thái đồng bộ", `<div class="screen-stack">
      <p class="hint">Chỉ thay đổi bản mẫu trên máy. Không gửi tệp hay yêu cầu thật.</p>
      <button type="button" class="choice-option" data-action="toggle-offline">
        <span class="grow"><strong>${state.offline ? "Bật lại kết nối mạng" : "Thử mất mạng"}</strong><br><small>${state.offline ? "Đang ngoại tuyến" : "Đang có mạng"}</small></span>${icon(state.offline ? "wifi" : "offline")}
      </button>
      <button type="button" class="choice-option" data-action="sim-unknown">
        <span class="grow"><strong>Mô phỏng Timeout sau POST (UNKNOWN_OUTCOME)</strong><br><small>Giữ khóa gửi cũ, yêu cầu đối chiếu M19</small></span>${icon("alert")}
      </button>
      <button type="button" class="choice-option" data-action="sim-stale">
        <span class="grow"><strong>Mô phỏng lỗi stale_clip ở Chặng 3 (DRN-021)</strong><br><small>Nạp lại mã clip mới trước khi thay</small></span>${icon("refresh")}
      </button>
    </div>`, btn);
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

  /* Profile & Settings (Crew 1b35a5a parity) */
  if (act === "profile-bucket") {
    const g = PROFILE_BUCKETS[Number(val)];
    if (!g) return;
    const rows = state.missions.filter(m => g.states.includes(m.state)).sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
    openSheet(g.title, rows.length
      ? missionListHtml(rows)
      : `<p class="hint">Không có chuyến bay trong mục ${esc(g.title)}.</p><button type="button" class="secondary-button" data-action="jump-screen" data-value="missions">Xem danh sách Khảo sát</button>`, btn);
    return;
  }
  if (act === "toggle-theme-switch") {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
    byId("theme-color")?.setAttribute("content", next === "dark" ? "#0e0c0d" : "#efece6");
    try { localStorage.setItem("roadguard.drone.theme", next); } catch { /* ignore */ }
    render();
    return;
  }
  if (act === "portrait") { openPortraitSheet(); return; }
  if (act === "portrait-pick") { byId("portrait-file")?.click(); return; }
  if (act === "portrait-adjust") {
    if (portraitSource) cropDronePortrait(portraitSource, btn).catch(() => showToast("Không mở được ảnh gốc."));
    return;
  }
  if (act === "portrait-remove") {
    openSheet("Gỡ ảnh đại diện?", `<p class="hint">Hồ sơ sẽ dùng lại hình đại diện mặc định.</p>
      <div class="pair" style="margin-top:12px"><button type="button" data-action="portrait">Hủy</button><button type="button" class="primary" data-action="portrait-clear">Gỡ ảnh</button></div>`);
    return;
  }
  if (act === "portrait-clear") {
    previewPortrait = ""; portraitSource = null;
    closeSheet(); showToast("Đã gỡ ảnh đại diện trong bản mẫu."); render();
    return;
  }
  if (act === "profile-phone" || act === "edit-profile") {
    const u = state.profile;
    openSheet("Sửa hồ sơ", `<form id="edit-drone-form" class="account-form" novalidate>
      <div class="edit-identity"><div class="edit-portrait">${portraitContent()}</div><div><b>${esc(u.username)}</b><small>${esc(u.email)}</small></div></div>
      <label>Tên hiển thị<input name="displayName" required maxlength="200" autocomplete="off" value="${esc(u.fullName)}"></label>
      <label>Số điện thoại<input name="phoneNumber" type="tel" autocomplete="off" placeholder="Thêm số điện thoại" value="${esc(u.phone || "")}"></label>
      <small id="prof-err" role="alert" hidden></small>
      <details class="account-readonly"><summary>Mã người dùng</summary><small>${esc(u.userId)}</small></details>
      <p class="hint">${state.offline ? "Bạn đang ngoại tuyến. Kết nối mạng để sửa thông tin." : "Thay đổi chỉ giữ đến khi tải lại bản mẫu."}</p>
      <div class="pair"><button type="button" data-action="close-sheet">Hủy</button><button type="submit" class="primary" disabled>Lưu thay đổi</button></div>
    </form>`, btn);
    const form = byId("edit-drone-form");
    const nameIn = form.elements.displayName;
    const phoneIn = form.elements.phoneNumber;
    const errEl = byId("prof-err");
    const subBtn = form.querySelector("button[type=submit]");
    const validate = () => {
      const n = nameIn.value.trim(), p = phoneIn.value.trim();
      const badPhone = p !== (u.phone || "") && p !== "" && !/^\+?[0-9\s]{7,15}$/.test(p);
      errEl.textContent = !n ? "Nhập tên hiển thị." : badPhone ? "Nhập từ 7 đến 15 chữ số, có thể bắt đầu bằng dấu +." : "";
      errEl.hidden = !errEl.textContent;
      subBtn.disabled = state.offline || !errEl.hidden || (n === u.fullName && p === (u.phone || ""));
    };
    form.addEventListener("input", validate);
    if (state.offline) { nameIn.disabled = true; phoneIn.disabled = true; }
    else if (act === "profile-phone") phoneIn.focus();
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      validate();
      if (subBtn.disabled) return;
      u.fullName = nameIn.value.trim().replace(/\s+/g, " ");
      u.shortName = u.fullName.split(/\s+/).at(-1) || u.fullName;
      if (phoneIn.value.trim() !== (u.phone || "")) {
        u.phone = phoneIn.value.trim() || null;
        u.phoneNumberConfirmed = false;
      }
      closeSheet();
      showToast("Đã cập nhật hồ sơ mẫu.");
      render();
    });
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
    const [mid, lid] = (val || "").split("|");
    state.prevTab = "missions"; state.missionId = mid || btn.dataset.mission; state.legId = lid || btn.dataset.leg; state.screen = "leg"; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "jump-map") {
    closeSheet();
    state.prevTab = "missions"; state.missionId = val; state.screen = "map"; window.scrollTo(0, 0); render();
    return;
  }
  if (act === "jump-clip-picker") {
    const [mid, lid] = (val || "").split("|");
    state.prevTab = "missions"; state.missionId = mid; state.legId = lid; state.screen = "leg"; render();
    openClipPickerSheet();
    return;
  }
  if (act === "jump-m19") {
    const [mid, lid] = (val || "").split("|");
    state.prevTab = "missions"; state.missionId = mid; state.legId = lid; state.screen = "leg"; render();
    openM19ResultSheet();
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
