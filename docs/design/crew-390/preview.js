"use strict";

const byId = id => document.getElementById(id);
const sheet = byId("sheet");
const main = byId("main");
const dayMs = 86400000;
const vietnamOffset = 7 * 60 * 60 * 1000;
const vietnamDay = time => Math.floor((time + vietnamOffset) / dayMs);
const localTime = (day, hour, minute = 0) => day * dayMs - vietnamOffset + (hour * 60 + minute) * 60000;
const weekday = day => (new Date(day * dayMs).getUTCDay() + 6) % 7;
const weekStart = day => day - weekday(day);
const dateFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];
const asDate = day => dateFormat.format(localTime(day, 12));
const shortDate = day => asDate(day).slice(0, 5);
const timedDate = time => timeFormat.format(time) + " · " + dateFormat.format(time);

const iconPaths = {
  home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
  list: "M9 5h10v16H5V5h4m0 0V3h6v4H9V5m0 7h6m-6 4h6",
  sync: "M20 7v4h-4m4 0a8 8 0 0 0-14-4L4 10m0 7v-4h4m-4 0a8 8 0 0 0 14 4l2-3",
  person: "M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 21v-2a7 7 0 0 1 14 0v2Z",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5m-2 7a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
  moon: "M20.8 15.4A9 9 0 0 1 8.6 3.2a9 9 0 1 0 12.2 12.2Z",
  bell: "M10 20a2 2 0 0 0 4 0M6 9a6 6 0 1 1 12 0v4l2 3H4l2-3V9Z",
  flask: "M9 3h6m-5 0v6l-5 8a2 2 0 0 0 2 4h10a2 2 0 0 0 2-4l-5-8V3M8 14h8",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  inbox: "M4 15 6 5h12l2 10v5H4v-5Zm0 0h5l1 2h4l1-2h5",
  camera: "M4 7h4l2-2h4l2 2h4v13H4V7Zm11 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  calendar: "M4 6h16v14H4V6Zm4-3v5m8-5v5M4 10h16",
  search: "m16 16 4 4m-2-9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  refresh: "M20 5v5h-5m5 0a8 8 0 1 0 0 5",
  filter: "M4 7h16m-16 5h16m-16 5h16M8 5v4m8 1v4m-6 1v4",
  file: "M6 3h8l4 4v14H6V3Zm8 0v5h4m-9 4h6m-6 4h6",
  close: "m6 6 12 12M18 6 6 18",
  check: "m5 12 4 4L19 6",
  info: "M12 11v5m0-8v.1m9 3.9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  alert: "m12 4 9 16H3l9-16Zm0 6v4m0 3v.1",
  back: "M20 12H4m6-6-6 6 6 6",
  pin: "M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + iconPaths[name] + '"/></svg>';

const changes = new Map();
const statuses = {
  queued: { title: "Chờ đồng bộ", tone: "neutral", icon: "sync", group: "active" },
  new: { title: "Chờ nhận", tone: "warning", icon: "inbox", group: "active" },
  accepted: { title: "Đã nhận", tone: "neutral", icon: "check", group: "active" },
  working: { title: "Đang làm", tone: "info", icon: "clock", group: "active" },
  submitted: { title: "Đã gửi hồ sơ", tone: "info", icon: "file", group: "active" },
  supplement: { title: "Cần sửa lại", tone: "warning", icon: "alert", group: "active" },
  completed: { title: "Hoàn thành", tone: "success", icon: "check", group: "done" },
  cancelled: { title: "Đã hủy", tone: "danger", icon: "close", group: "other" },
  rejected: { title: "Đã từ chối", tone: "neutral", icon: "close", group: "history" }
};

const modes = { field:"Xác minh", measure: "Đo đạc", normal: "Sửa theo kế hoạch", survey: "Khảo sát" };
const acceptance = { all: "Tất cả tiếp nhận", pending: "Chờ tiếp nhận", accepted: "Đã nhận", rejected: "Đã từ chối", supplement: "Cần sửa lại" };
const scenarios = {
  ready: "Danh sách đầy đủ",
  pages: "Việc nằm ở trang tiếp theo",
  partial: "Lỗi tải trang tiếp theo",
  loading: "Đang tải lần đầu",
  empty: "Danh sách trống",
  error: "Lỗi tải danh sách",
  history: "Chỉ có lịch sử từ chối"
};

let today = vietnamDay(Date.now());
const state = {
  current: { screen: "home" },
  scope: { kind: "date", day: today, followsToday: true },
  week: weekStart(today),
  filters: { group: "active", mode: "all", acceptance: "all", search: "" },
  scenario: "ready",
  page: 1,
  refreshing: false,
  scroll: { home: 0, tasks: 0 }
};
let pendingSearch;
let pendingLoad;
let sheetOpener;
const actionButton = (label, action, css = "text-button", extra = "") =>
  '<button type="button" class="' + css + '" data-action="' + action + '" ' + extra + '>' + label + '</button>';

function buildDemoTasks(day) {
  const entries = [
    ["041", "Đo vết nứt xiên", "Tuyến N3 · Km01+240", "measure", "working", localTime(day, 23, 59)],
    ["042", "Vá ổ gà", "Tuyến N6 · Km01+780", "normal", "submitted", localTime(day, 23, 59)],
    ["039", "Khảo sát toàn tuyến", "Tuyến N2 · 6,8 km", "survey", "completed", localTime(day, 23, 59)],
    ["038", "Sửa lại vết nứt ngang", "Tuyến N7 · Km00+260", "normal", "supplement", localTime(day - 1, 15)],
    ["044", "Khảo sát toàn tuyến", "Tuyến N8 · 10 km", "survey", "new", localTime(day + 1, 9)],
    ["045", "Kiểm tra mép đường tại đoạn tiếp giáp khu dân cư", "Đường bê tông liên ấp qua khu dân cư phía Bắc và điểm giao cắt với đường vào khu sản xuất · Km05+480", "field", "accepted", localTime(day + 2, 15)],
    ["046", "Đo vết nứt theo chiều dọc", "Tuyến N4 · Km03+300", "measure", "new", null],
    ["036", "Đo kiểm trước khi sửa tấm bê tông", "Tuyến N2 · Km01+090", "normal", "completed", localTime(day - 2, 11)],
    ["040", "Khảo sát khu vực lún cục bộ", "Tuyến N1 · Km00+370", "measure", "cancelled", localTime(day, 12)],
    ["034", "Phân công đã từ chối", "", "", "rejected", null],
    ["032", "Khảo sát tuyến N1", "Tuyến N1 · 5 km", "survey", "accepted", localTime(day - 7, 10)],
    ["058", "Sửa 3 vị trí trên tuyến", "Tuyến N5 · Km00+140", "normal", "accepted", localTime(day + 7, 16)]
  ];
  return entries.map(([suffix, title, location, mode, status, due]) => ({
    id: "FIELD-DEMO-" + suffix,
    code: "FIELD-" + suffix,
    title,
    location,
    mode,
    status: changes.get(suffix) || status,
    due
  }));
}

function dataView() {
  const all = buildDemoTasks(today);
  if (state.scenario === "empty" || state.scenario === "loading" || state.scenario === "error") return { items: [], more: false };
  if (state.scenario === "history") return { items: all.filter(task => task.status === "rejected"), more: false };
  const first = all.filter(task => task.due === null || vietnamDay(task.due) < today);
  const paginated = state.scenario === "pages" || state.scenario === "partial";
  const loaded = paginated ? state.page === 1 ? first : [...first, ...all] : all;
  return { items: [...new Map(loaded.map(task => [task.id, task])).values()], more: paginated && state.page === 1 };
}

function homeItems(items, now) {
  const actionable = items.filter(needsCrew);
  const tracked = items.filter(task => ["active", "done"].includes(statuses[task.status].group));
  switch (state.scope.kind) {
    case "date": return tracked.filter(task => task.due !== null && vietnamDay(task.due) === state.scope.day);
    case "overdue": return actionable.filter(task => task.due !== null && task.due < now);
    case "undated": return actionable.filter(task => task.due === null);
    default: return tracked;
  }
}

function taskItems(items) {
  const filter = state.filters;
  return items.filter(task => {
    const searchMatch = searchKey([task.id,task.code,task.title,task.location].join(" ")).includes(searchKey(filter.search));
    if (filter.acceptance === "rejected") return searchMatch && task.status === "rejected";
    if (!searchMatch || statuses[task.status].group !== filter.group) return false;
    if (filter.mode !== "all" && task.mode !== filter.mode) return false;
    if (filter.acceptance === "pending") return task.status === "new";
    if (filter.acceptance === "supplement") return task.status === "supplement";
    if (filter.acceptance === "accepted") return ["accepted", "working", "submitted", "supplement", "completed", "queued"].includes(task.status);
    return true;
  });
}

function dueGroups(items, now, isActive) {
  const groupTitles = [isActive ? "Quá hạn" : "Hạn đã qua", "Hôm nay", "Ngày mai", "Tuần này", "Sau tuần này", "Chưa có hạn", "Đã chốt hồ sơ"];
  const groups = groupTitles.map(title => ({ title, items: [] }));
  const weekEnd = weekStart(today) + 6;
  const sorted = [...items].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.code.localeCompare(b.code));
  for (const task of sorted) {
    const day = vietnamDay(task.due);
    const index = task.due === null ? 5 : task.due < now && isActive && !needsCrew(task) ? 6 : task.due < now ? 0 : day === today ? 1 : day === today + 1 ? 2 : day <= weekEnd ? 3 : 4;
    groups[index].items.push(task);
  }
  return groups.filter(group => group.items.length);
}

function scopeLabel() {
  const { kind, day } = state.scope;
  if (kind === "date") return day === today ? "Hôm nay" : shortDate(day);
  return { all: "Mọi ngày", overdue: "Quá hạn", undated: "Chưa có hạn" }[kind];
}

function refreshClock() {
  const currentDay = vietnamDay(Date.now());
  if (currentDay === today) return false;
  today = currentDay;
  if (state.scope.followsToday) selectToday();
  return true;
}

function renderCalendar(items) {
  const { week, scope } = state;
  const month = day => asDate(day).slice(3);
  byId("calendar-title").textContent = month(week) === month(week + 6)
    ? "Tháng " + month(week)
    : shortDate(week) + " – " + asDate(week + 6);
  byId("week").innerHTML = weekdays.map((label, index) => {
    const day = week + index;
    const isToday = day === today;
    const selected = scope.kind === "date" && scope.day === day;
    return actionButton('<span class="weekday">' + label + '</span><span class="weekday-short">' + label.replace("Thứ ", "T") + '</span><span class="number">' + asDate(day).slice(0, 2) + '</span>',
      "day", "day"+(items.some(t=>t.due && vietnamDay(t.due)===day && ["active","done"].includes(statuses[t.status].group))?" has-due":""), 'data-value="' + day + '" aria-label="' + (isToday ? "Hôm nay, " : "") + label + " " + asDate(day) + '" aria-pressed="' + selected + '"' + (isToday ? ' aria-current="date"' : ""));
  }).join("");

}

function statusBadge(task) {
  const status = statuses[task.status];
  return '<span class="badge" data-tone="' + status.tone + '">' + icon(status.icon) + status.title + '</span>';
}

function taskList(items) {
  return '<ul class="task-list">' + items.map(task => {
    const due = task.due === null ? "Chưa có hạn" : timeFormat.format(task.due) +
      (vietnamDay(task.due) === today ? "" : " · " + shortDate(vietnamDay(task.due)));
    const location = task.location.split(" · ");
    const assigned=assignedAt(task);
    const late=task.due!=null && task.due<Date.now() && needsCrew(task);
    const row = `<span class="task-visual"><img class="task-thumb" src="${photoFor(task)}" alt=""><i>${icon(modeIcon(task))}</i></span>
      <span class="task-info">
        <span class="row-meta"><strong class="task-code mono">${task.code}</strong>${statusBadge(task)}</span>
        <span class="task-title">${task.title}</span>
        ${task.location?`<span class="task-location">${icon("pin")}<span>${location[0]}</span>${location[1] ? " · " + location[1] : ""}</span>`:""}
        <span class="deadline${late?" late":""}">${icon("clock")}${late?"Trễ hạn · ":task.due?"Hạn ":""}${due}</span>
        ${task.status==="new"&&assigned?`<span class="assigned-label">${icon("inbox")}Giao ${timeFormat.format(assigned)} · ${vietnamDay(assigned)===today?"Hôm nay":shortDate(vietnamDay(assigned))}</span>`:""}
      </span>`;
    return '<li data-task="' + task.code + '">' + actionButton(row, "detail", "task-row panel", 'data-value="' + task.id + '"') + '</li>';
  }).join("") + '</ul>';
}

function message(title, copy, cta = "") {
  return '<section class="empty-state panel"><h3>' + title + '</h3><p>' + copy + '</p>' + cta + '</section>';
}

function resultsMarkup(items, more, isHome, now) {
  if (state.scenario === "loading") {
    return '<div class="loading panel" role="status"><p>Đang tải nhiệm vụ…</p><span class="skeleton-line"></span><span class="skeleton-line"></span>' +
      actionButton("Xem kết quả tải mẫu", "finish-loading", "text-button") + '</div>';
  }
  if (state.scenario === "error") return message("Chưa tải được nhiệm vụ", "Bạn có thể thử tải lại danh sách.", actionButton("Thử lại", "retry"));
  let markup = state.refreshing ? '<div class="status-message" role="status">' + icon("refresh") + '<p>Đang cập nhật danh sách…</p></div>' : "";
  if (more && state.scenario === "partial") {
    markup += '<div class="status-message" role="status">' + icon("alert") + '<div><p>Không tải được trang tiếp theo. Mục đã tải vẫn hiển thị.</p>' + actionButton("Thử tải tiếp", "retry-more") + '</div></div>';
  }
  if (items.length) {
    markup += isHome || state.filters.acceptance === "rejected" ? taskList(items) : dueGroups(items, now, state.filters.group === "active")
      .map(group => `<section><h3 class="group-title${group.title==='Quá hạn'?' late':''}">${group.title} <span>${group.items.length}</span></h3>` + taskList(group.items) + '</section>').join("");
  } else if (more) {
    markup += message("Chưa thấy việc trong phần đã tải", "Tải thêm để xem các nhiệm vụ còn lại.");
  } else {
    const canReset = !isHome && hasFilters();
    const cta = isHome ? actionButton("Xem tất cả", "all-tasks") : canReset ? actionButton("Xóa bộ lọc", "clear-filters") : "";
    markup += message("Không có nhiệm vụ", isHome ? "Không có việc trong phạm vi đang xem." : "Danh sách hiện không có việc phù hợp.", cta);
  }
  if (more && state.scenario !== "partial") markup += actionButton("Tải thêm", "load-more", "secondary-button load-more");
  return markup;
}

function renderHome() {
  const now = Date.now();
  const { items, more } = dataView();
  renderCalendar(items);
  renderSummary(items, more, now);
  const filtered = homeItems(items, now);

  const headlines = { all: "Nhiệm vụ đã tải", overdue: "Việc quá hạn", undated: "Việc chưa có hạn" };
  const scope = scopeLabel();
  const dateTitle = scope === "Hôm nay" ? "Việc hôm nay" : "Việc ngày " + scope;
  byId("home-tasks-title").textContent = headlines[state.scope.kind] ?? dateTitle;
  renderAgenda(filtered, items, more);
  const activeFirst = [...filtered].sort((a, b) => Number(needsCrew(b))-Number(needsCrew(a)) || (a.status === "completed") - (b.status === "completed") || (a.due ?? Infinity) - (b.due ?? Infinity));
  byId("home-results").innerHTML = resultsMarkup(activeFirst, more, true, now);
}

function hasFilters() {
  return state.filters.acceptance !== "all" || state.filters.mode !== "all" || Boolean(state.filters.search);
}

function renderTasks() {
  const { items, more } = dataView();
  renderInbox(items,more);
  byId("tasks-results").innerHTML = resultsMarkup(taskItems(items), more, false, Date.now());
  const history = state.filters.acceptance === "rejected";
  for (const control of byId("segments").querySelectorAll("button")) {
    control.setAttribute("aria-pressed", String(!history && control.dataset.value === state.filters.group));
  }
  const filterLabel = byId("active-filters");
  const labels = [];
  if (state.filters.acceptance !== "all") labels.push(acceptance[state.filters.acceptance]);
  if (state.filters.mode !== "all") labels.push(modes[state.filters.mode]);
  filterLabel.hidden = labels.length === 0;
  filterLabel.innerHTML = labels.map(label => '<span class="badge">' + label + '</span>').join("") +
    (labels.length ? actionButton("Xóa lọc", "clear-filters") : "");
  byId("filter-toggle").classList.toggle("is-filtered", labels.length > 0);
}

function announce(text) {
  byId("announcer").textContent = text;
}

function applyTheme(theme, save = false) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle("dark", theme === "dark");
  byId("theme-color").content = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
  byId("profile-theme")?.setAttribute("aria-checked",String(theme==="dark"));
  if (save) {
    try { localStorage.setItem("roadguard.theme", theme); } catch { /* Theme still works in this tab. */ }
  }
}

function selectToday() {
  state.week = weekStart(today);
  state.scope = { kind: "date", day: today, followsToday: true };
}

function selectDate(day) {
  state.scope = state.scope.kind === "date" && state.scope.day === day
    ? { kind: "all" }
    : { kind: "date", day, followsToday: false };
}

function shiftWeek(step) {
  const offset = state.scope.kind === "date" ? weekday(state.scope.day) : weekday(today);
  state.week += step * 7;
  state.scope = { kind: "date", day: state.week + offset, followsToday: false };
}

function syncCalendarFocus() {
  const selected = byId("week").querySelector('[aria-pressed="true"]');
  if (selected) selected.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function openSheet(title, html, restore = false) {
  byId("toast").hidden = true;
  if (!sheet.open && !restore) {
    sheetOpener = document.activeElement;
    history.replaceState({ ...state.current, top: window.scrollY }, "");
    history.pushState({ ...state.current, overlay: true }, "");
  }
  byId("sheet-title").textContent = title;
  byId("sheet-content").innerHTML = html;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  sheet.querySelector("[data-action='close-sheet']").focus({preventScroll:true});
}

function filtersSheet() {
  const options = (map, selected) => Object.entries(map).map(([value, title]) =>
    '<option value="' + value + '"' + (value === selected ? " selected" : "") + '>' + title + '</option>').join("");
  openSheet("Bộ lọc", '<form id="filter-form"><label class="sheet-field">Tiếp nhận<select name="acceptance">' +
    options(acceptance, state.filters.acceptance) + '</select></label><label class="sheet-field">Chế độ<select name="mode">' +
    options({ all: "Tất cả chế độ", ...modes }, state.filters.mode) +
    '</select></label><div class="sheet-actions"><button class="sheet-button primary" type="submit">Áp dụng</button>' +
    actionButton("Đặt lại", "clear-filters", "sheet-button") + '</div></form>');
  const form = byId("filter-form");
  form.elements.mode.disabled = form.elements.acceptance.value === "rejected";
  form.elements.acceptance.addEventListener("change", event => {
    form.elements.mode.disabled = event.target.value === "rejected";
  });
}

function scenariosSheet() {
  openSheet("Tình huống xem thử", '<p>Chọn dữ liệu để kiểm tra giao diện.</p><div class="scenario-options">' +
    Object.entries(scenarios).map(([key, label]) => actionButton(label, "scenario", "sheet-button",
      'data-value="' + key + '" aria-pressed="' + (state.scenario === key) + '"')).join("") + '</div>');
}

function setScenario(key) {
  window.clearTimeout(pendingLoad);
  state.refreshing = false;
  state.scenario = key;
  state.page = 1;
  state.filters.acceptance = key === "history" ? "rejected" : "all";
  state.filters.mode = "all";
  state.filters.group = "active";
  state.filters.search = "";
  byId("search").value = "";
  window.clearTimeout(pendingSearch);
  selectToday();
  renderContents();
  announce(scenarios[key]);
}

function resolvePageFailure() {
  state.scenario = "pages";
  state.page = 2;
  renderContents();
  focusResults();
  announce("Đã tải trang tiếp theo");
}

function focusResults() {
  const results = byId(state.current.screen + "-results");
  if (!results) return;
  results.tabIndex = -1;
  results.focus({ preventScroll: true });
}

function resetFilters() {
  state.filters.mode = "all";
  state.filters.acceptance = "all";
  state.filters.search = "";
  byId("search").value = "";
  window.clearTimeout(pendingSearch);
  renderTasks();
}

function scheduleSearch(term) {
  window.clearTimeout(pendingSearch);
  pendingSearch = window.setTimeout(() => {
    state.filters.search = term.trim().toLowerCase();
    renderTasks();
  }, 220);
}

function runRefresh() {
  if (state.refreshing) return;
  if (state.scenario === "error" || state.scenario === "loading") {
    setScenario("ready");
    return;
  }
  state.refreshing = true;
  renderContents();
  pendingLoad = window.setTimeout(() => {
    state.refreshing = false;
    renderContents();
    announce("Đã tải lại danh sách minh họa");
  }, 500);
}

const actions = {
  theme() {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
  },
  scenarios: scenariosSheet,
  scenario(button) {
    setScenario(button.dataset.value);
    if (["home", "tasks"].includes(state.current.screen) && button.dataset.value !== "history") dismiss();
    else show({screen:"tasks"});
  },
  "close-sheet"() { dismiss(); },
  "previous-week"() { shiftWeek(-1); renderHome(); syncCalendarFocus(); },
  "next-week"() { shiftWeek(1); renderHome(); syncCalendarFocus(); },
  today() { selectToday(); renderHome(); syncCalendarFocus(); },
  day(button) {
    const day = Number(button.dataset.value);
    selectDate(day);
    renderHome();
    byId("week").querySelector('[data-value="' + day + '"]').focus({ preventScroll: true });
    announce("Đang xem " + scopeLabel());
  },
  overdue() { state.scope = { kind: state.scope.kind === "overdue" ? "all" : "overdue" }; renderHome(); },
  undated() { state.scope = { kind: state.scope.kind === "undated" ? "all" : "undated" }; renderHome(); },
  segment(button) {
    state.filters.group = button.dataset.value;
    if (state.filters.acceptance === "rejected" || (state.filters.group!=="active" && ["pending","supplement"].includes(state.filters.acceptance))) state.filters.acceptance = "all";
    renderTasks();
  },
  filters: filtersSheet,
  "clear-filters"() {
    resetFilters();
    if (sheet.open) dismiss();
    else byId("filter-toggle").focus({ preventScroll: true });
  },
  refresh: runRefresh,
  retry() { setScenario("ready"); focusResults(); },
  "load-more": resolvePageFailure,
  "retry-more": resolvePageFailure,
  "finish-loading"() { setScenario("ready"); focusResults(); }
};

document.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (button && !button.disabled) actions[button.dataset.action]?.(button);
});
document.addEventListener("submit", event => {
  if (event.target.id !== "filter-form") return;
  event.preventDefault();
  const form = event.target;
  state.filters.acceptance = form.elements.acceptance.value;
  if(["pending","supplement"].includes(state.filters.acceptance)) state.filters.group="active";
  state.filters.mode = state.filters.acceptance === "rejected" ? "all" : form.elements.mode.value;
  dismiss();
  renderTasks();
  announce("Đã áp dụng bộ lọc");
});
byId("search").addEventListener("input", event => scheduleSearch(event.target.value));
document.addEventListener("visibilitychange", () => { if (!document.hidden && refreshClock()) renderContents(); });
window.setInterval(() => { if (refreshClock()) renderContents(); }, 15000);
