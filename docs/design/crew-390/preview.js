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

const statuses = {
  new: { title: "Chờ nhận nhiệm vụ", tone: "warning", icon: "inbox", group: "active" },
  accepted: { title: "Đã nhận", tone: "neutral", icon: "check", group: "active" },
  working: { title: "Đang thực hiện", tone: "info", icon: "clock", group: "active" },
  submitted: { title: "Đã gửi hồ sơ", tone: "info", icon: "file", group: "active" },
  supplement: { title: "Cần bổ sung", tone: "warning", icon: "alert", group: "active" },
  completed: { title: "Hoàn thành", tone: "success", icon: "check", group: "done" },
  cancelled: { title: "Đã hủy", tone: "neutral", icon: "close", group: "other" },
  rejected: { title: "Đã từ chối", tone: "neutral", icon: "close", group: "history" }
};

const modes = { measure: "Chỉ đo kiểm", normal: "Sửa theo kế hoạch", fast: "Sửa nhanh có điều kiện" };
const acceptance = { all: "Tất cả tiếp nhận", pending: "Chờ tiếp nhận", accepted: "Đã nhận", rejected: "Đã từ chối", supplement: "Cần bổ sung" };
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
    ["041", "Đo vết nứt tấm bê tông", "Tuyến N3 · Km01+240", "measure", "working", localTime(day, 23, 59)],
    ["042", "Sửa mép tấm bê tông", "Tuyến N3 · Km01+780", "normal", "submitted", localTime(day, 23, 59)],
    ["039", "Khảo sát điểm đọng nước", "Tuyến N2 · Km00+680", "measure", "completed", localTime(day, 23, 59)],
    ["038", "Đo sụt lề tại vị trí tiếp giáp", "Tuyến N2 · Km00+260", "measure", "supplement", localTime(day - 1, 15)],
    ["044", "Kiểm tra ổ gà trên mặt đường bê tông", "Tuyến N3 · Km02+150", "fast", "new", localTime(day + 1, 9)],
    ["045", "Kiểm tra mép đường tại đoạn tiếp giáp khu dân cư", "Đường bê tông liên ấp qua khu dân cư phía Bắc và điểm giao cắt với đường vào khu sản xuất · Km05+480", "measure", "accepted", localTime(day + 2, 15)],
    ["046", "Đo vết nứt theo chiều dọc", "Tuyến N4 · Km03+300", "measure", "new", null],
    ["036", "Đo kiểm trước khi sửa tấm bê tông", "Tuyến N2 · Km01+090", "normal", "completed", localTime(day - 2, 11)],
    ["040", "Khảo sát khu vực lún cục bộ", "Tuyến N1 · Km00+370", "measure", "cancelled", localTime(day, 12)],
    ["034", "Phân công đã từ chối", "", "", "rejected", null],
    ["032", "Đo kiểm mép tấm trong tuần trước", "Tuyến N1 · Km02+100", "measure", "accepted", localTime(day - 7, 10)],
    ["058", "Đo hư hỏng tại đầu tuyến", "Tuyến N5 · Km00+140", "measure", "accepted", localTime(day + 7, 16)]
  ];
  return entries.map(([suffix, title, location, mode, status, due]) => ({
    id: "FIELD-DEMO-" + suffix,
    code: "FIELD-" + suffix,
    title,
    location,
    mode,
    status,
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
  const actionable = items.filter(task => statuses[task.status].group === "active");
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
    const searchMatch = (task.id + " " + task.code).toLowerCase().includes(filter.search);
    if (filter.acceptance === "rejected") return searchMatch && task.status === "rejected";
    if (!searchMatch || statuses[task.status].group !== filter.group) return false;
    if (filter.mode !== "all" && task.mode !== filter.mode) return false;
    if (filter.acceptance === "pending") return task.status === "new";
    if (filter.acceptance === "supplement") return task.status === "supplement";
    if (filter.acceptance === "accepted") return ["accepted", "working", "submitted", "supplement", "completed"].includes(task.status);
    return true;
  });
}

function dueGroups(items, now, isActive) {
  const groupTitles = [isActive ? "Quá hạn" : "Hạn đã qua", "Hôm nay", "Ngày mai", "Tuần này", "Sau tuần này", "Chưa có hạn"];
  const groups = groupTitles.map(title => ({ title, items: [] }));
  const weekEnd = weekStart(today) + 6;
  const sorted = [...items].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.code.localeCompare(b.code));
  for (const task of sorted) {
    const day = vietnamDay(task.due);
    const index = task.due === null ? 5 : task.due < now ? 0 : day === today ? 1 : day === today + 1 ? 2 : day <= weekEnd ? 3 : 4;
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

function renderCalendar() {
  const { week, scope } = state;
  const month = day => asDate(day).slice(3);
  byId("today-label").textContent = "HÔM NAY · " + shortDate(today);
  byId("calendar-title").textContent = month(week) === month(week + 6)
    ? "Tháng " + month(week)
    : shortDate(week) + " – " + asDate(week + 6);
  byId("week").innerHTML = weekdays.map((label, index) => {
    const day = week + index;
    const isToday = day === today;
    const selected = scope.kind === "date" && scope.day === day;
    return actionButton('<span class="weekday">' + label + '</span><span class="number mono">' + asDate(day).slice(0, 2) + '</span>',
      "day", "day", 'data-value="' + day + '" aria-label="' + (isToday ? "Hôm nay, " : "") + label + " " + asDate(day) + '" aria-pressed="' + selected + '"' + (isToday ? ' aria-current="date"' : ""));
  }).join("");
  for (const kind of ["overdue", "undated"]) {
    document.querySelector('[data-action="' + kind + '"]').setAttribute("aria-pressed", String(scope.kind === kind));
  }
}

function renderProgress(items, more) {
  let value = "";
  let track = "";
  if (!["loading", "error"].includes(state.scenario)) {
    const complete = items.filter(task => task.status === "completed").length;
    if (more) value = '<span class="progress-note">' + items.length + ' việc đã tải</span>';
    else if (items.length) {
      value = '<div class="progress-value"><strong class="mono" data-testid="progress-value">' + complete + '/' + items.length + '</strong><span>đã hoàn thành</span></div>';
      track = '<progress value="' + complete + '" max="' + items.length + '" aria-label="Tiến độ ' + scopeLabel() + '"></progress>';
    }
  }
  byId("progress-panel").innerHTML = '<div class="section-top"><div><h2>Tiến độ nhiệm vụ</h2><p class="progress-scope">' + scopeLabel() + '</p></div>' + value + '</div>' + track;
}

function statusBadge(task) {
  const status = statuses[task.status];
  return '<span class="badge" data-tone="' + status.tone + '">' + icon(status.icon) + status.title + '</span>';
}

function taskList(items) {
  return '<ul class="task-list panel">' + items.map(task => {
    const due = task.due === null ? "Chưa có hạn" : timedDate(task.due);
    const contents = '<span class="task-info"><span class="row-meta"><span class="task-code mono">' + task.code + '</span>' + statusBadge(task) +
      '</span><span class="task-title">' + task.title + '</span>' +
      (task.location ? '<span class="task-location">' + task.location + '</span>' : "") +
      '<span class="row-meta end">' + (task.mode ? '<span>' + modes[task.mode] + '</span><span class="separator" aria-hidden="true"></span>' : "") +
      '<span class="mono">' + due + '</span></span></span><span class="row-arrow">' + icon("right") + '</span>';
    return '<li data-task="' + task.code + '">' + actionButton(contents, "detail", "task-row", 'data-value="' + task.id + '"') + '</li>';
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
      .map(group => '<section><h3 class="group-title">' + group.title + '</h3>' + taskList(group.items) + '</section>').join("");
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
  renderCalendar();
  const { items, more } = dataView();
  const filtered = homeItems(items, now);
  renderProgress(filtered, more);
  const headlines = { all: "Nhiệm vụ đã tải", overdue: "Việc quá hạn", undated: "Việc chưa có hạn" };
  const scope = scopeLabel();
  const dateTitle = scope === "Hôm nay" ? "Việc hôm nay" : "Việc ngày " + scope;
  byId("home-tasks-title").textContent = headlines[state.scope.kind] ?? dateTitle;
  const activeFirst = [...filtered].sort((a, b) => (a.status === "completed") - (b.status === "completed") || (a.due ?? Infinity) - (b.due ?? Infinity));
  byId("home-results").innerHTML = resultsMarkup(activeFirst, more, true, now);
}

function hasFilters() {
  return state.filters.acceptance !== "all" || state.filters.mode !== "all" || Boolean(state.filters.search);
}

function renderTasks() {
  const { items, more } = dataView();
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
  byId("local-draft").hidden = state.filters.group !== "active" || hasFilters() || !["ready", "pages", "partial"].includes(state.scenario);
}

const handoffs = {
  receiving: { title: "Nhận việc", text: "Màn nhận phân công nằm ngoài phần thử này. Bạn có thể xem nhóm Chờ tiếp nhận trong Công việc.", link: "Xem việc chờ tiếp nhận" },
  photo: { title: "Chọn việc để chụp", text: "Ảnh sẽ được chụp từ nhiệm vụ đã chọn. Bạn có thể thử mở một nhiệm vụ trong Công việc.", link: "Xem Công việc" },
  sync: { title: "Đồng bộ", text: "Mẫu này chỉ xem giao diện. Tiến độ gửi ảnh và hồ sơ sẽ hiển thị tại đây trong ứng dụng." },
  profile: { title: "Hồ sơ", text: "Thông tin tài khoản sẽ hiển thị tại đây trong ứng dụng. Bản mẫu dùng tên và mã minh họa." },
  notices: { title: "Thông báo", text: "Thông báo phân công và nhắc hạn sẽ hiển thị tại đây trong ứng dụng." }
};

function backButton() {
  return actionButton(icon("back") + "Quay lại", "back", "secondary-button back-button");
}

function renderDetail(id) {
  const task = buildDemoTasks(today).find(item => item.id === id);
  if (!task) return show({ screen: "tasks" }, false);
  const fields = [
    ["Mã nhiệm vụ", '<span class="mono">' + task.id + '</span>'],
    ["Chế độ", task.mode ? modes[task.mode] : "Không có trong lịch sử"],
    ["Vị trí", task.location || "Chưa có thông tin"],
    ["Hạn", task.due !== null ? timedDate(task.due) : "Chưa có hạn"]
  ];
  byId("detail").innerHTML = backButton() + '<h1 id="detail-title" tabindex="-1">' + task.title + '</h1><dl class="detail-card panel">' +
    '<dt>Trạng thái</dt><dd>' + statusBadge(task) + '</dd>' + fields.map(([key, value]) => "<dt>" + key + "</dt><dd>" + value + "</dd>").join("") +
    '</dl><p class="detail-note">Chi tiết minh họa · Xem thông tin nhiệm vụ</p>';
}

function renderHandoff(key) {
  const item = handoffs[key];
  byId("handoff").innerHTML = backButton() + '<h1 id="handoff-title" tabindex="-1">' + item.title + '</h1>' +
    '<div class="empty-state panel detail-card"><p>' + item.text + '</p>' +
    (item.link ? actionButton(item.link, "handoff-tasks") : "") + '</div>';
}

function renderContents() {
  renderHome();
  renderTasks();
}

function show(next, push = true) {
  const current = state.current;
  if (push && (current.screen === "home" || current.screen === "tasks")) state.scroll[current.screen] = window.scrollY;
  if (push) history.pushState(next, "");
  state.current = next;
  if (next.screen === "detail") renderDetail(next.id);
  if (next.screen === "handoff") renderHandoff(next.key);
  for (const el of main.querySelectorAll(".screen")) el.hidden = el.id !== next.screen;
  const active = next.screen === "handoff" && ["sync", "profile"].includes(next.key) ? next.key
    : next.screen === "detail" || next.screen === "handoff" ? next.from : next.screen;
  for (const control of document.querySelectorAll(".dock button")) {
    if (control.dataset.value === active) control.setAttribute("aria-current", "page");
    else control.removeAttribute("aria-current");
  }
  const previousRow = !push && current.screen === "detail" && next.screen === current.from
    ? byId(next.screen).querySelector('[data-value="' + current.id + '"]')
    : null;
  (previousRow || byId(next.screen + "-title"))?.focus({ preventScroll: true });
  window.scrollTo({ top: push ? 0 : state.scroll[next.screen] ?? 0, behavior: "instant" });
}

function announce(text) {
  byId("announcer").textContent = text;
}

function applyTheme(theme, save = false) {
  document.documentElement.dataset.theme = theme;
  byId("theme-color").content = theme === "dark" ? "#0e0c0d" : "#efece6";
  const button = byId("theme-toggle");
  button.innerHTML = icon(theme === "dark" ? "sun" : "moon");
  button.setAttribute("aria-label", theme === "dark" ? "Đổi sang giao diện sáng" : "Đổi sang giao diện tối");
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

function openSheet(title, html) {
  sheetOpener = document.activeElement;
  byId("sheet-title").textContent = title;
  byId("sheet-content").innerHTML = html;
  sheet.showModal();
  sheet.querySelector("select, [aria-pressed='true'], [data-action='close-sheet']").focus();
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
    sheet.close();
  },
  "close-sheet"() { sheet.close(); },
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
  nav(button) {
    const key = button.dataset.value;
    if (key === state.current.screen || key === state.current.key) return;
    if (key === "home" || key === "tasks") show({ screen: key });
    else show({ screen: "handoff", key, from: state.current.from || state.current.screen });
  },
  "all-tasks"() { show({ screen: "tasks" }); },
  "handoff-tasks"() {
    if (state.current.key === "receiving") {
      resetFilters();
      state.filters.group = "active";
      state.filters.acceptance = "pending";
      renderTasks();
    }
    show({ screen: "tasks" });
  },
  receiving() { show({ screen: "handoff", key: "receiving", from: state.current.screen }); },
  photo() { show({ screen: "handoff", key: "photo", from: state.current.screen }); },
  notices() { show({ screen: "handoff", key: "notices", from: state.current.from || state.current.screen }); },
  detail(button) { show({ screen: "detail", id: button.dataset.value, from: state.current.screen }); },
  back() { history.back(); },
  segment(button) {
    state.filters.group = button.dataset.value;
    if (state.filters.acceptance === "rejected") state.filters.acceptance = "all";
    renderTasks();
  },
  filters: filtersSheet,
  "clear-filters"() {
    resetFilters();
    if (sheet.open) sheet.close();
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
  state.filters.mode = state.filters.acceptance === "rejected" ? "all" : form.elements.mode.value;
  sheet.close();
  renderTasks();
  announce("Đã áp dụng bộ lọc");
});
byId("search").addEventListener("input", event => scheduleSearch(event.target.value));
sheet.addEventListener("close", () => {
  if (sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
});
window.addEventListener("popstate", event => show(event.state || { screen: "home" }, false));
document.addEventListener("visibilitychange", () => { if (!document.hidden && refreshClock()) renderContents(); });
window.setInterval(() => { if (refreshClock()) renderContents(); }, 15000);

for (const element of document.querySelectorAll("[data-icon]")) element.insertAdjacentHTML("afterbegin", icon(element.dataset.icon));
let theme = "dark";
try { if (localStorage.getItem("roadguard.theme") === "light") theme = "light"; } catch { /* Retain default. */ }
applyTheme(theme);
history.replaceState(state.current, "");
renderContents();
