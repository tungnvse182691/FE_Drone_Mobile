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

const screenRegistry = {
  "wo-detail": ["Chi tiết nhiệm vụ", "Công việc", "Xem đầy đủ gói được giao, chính sách và trạng thái từng bước."],
  receiving: ["Tiếp nhận nhiệm vụ", "Công việc", "Nhận online trước khi đi hiện trường. Sau đó có thể tiếp tục làm khi mất mạng."],
  notifications: ["Thông báo", "Hệ thống", "Nhắc hạn, yêu cầu bổ sung và kết quả đồng bộ của Crew."],
  navigation: ["Dẫn đường", "Hiện trường", "Dẫn đến tuyến và điểm lỗi bằng bản đồ minh họa."],
  "task-map": ["Bản đồ nhiệm vụ", "Hiện trường", "Xem toàn tuyến, các lỗi và vùng bán kính 60 m."],
  "report-defect": ["Báo lỗi", "Hiện trường", "Ghi nhận lỗi phát hiện trong chuyến khảo sát."],
  "field-discovery": ["Khảo sát hiện trường", "Hiện trường", "Chụp tối thiểu 3 ảnh và lưu lỗi mới thành nháp offline."],
  "field-review": ["Đo và đánh giá", "Hiện trường", "Nhập kích thước, tự tính thể tích và đối chiếu Fast Track."],
  viewfinder: ["Chụp bằng chứng", "Hiện trường", "Khung camera minh họa cho ảnh trước, sau và ảnh đo."],
  progress: ["Tiến độ sửa chữa", "Sửa chữa", "Theo dõi từng lỗi trong gói NORMAL hoặc Fast Track."],
  complete: ["Xác nhận hoàn thành", "Sửa chữa", "Nộp đủ ảnh trước và sau, ghi nhận GPS tại hiện trường."],
  "repair-correction": ["Yêu cầu sửa lại", "Sửa chữa", "Xem lỗi PM trả về và thực hiện lại đúng lỗi đó."],
  "execution-timeline": ["Nhật ký thực hiện", "Sửa chữa", "Theo dõi dấu thời gian, người thực hiện và đồng bộ."],
  sync: ["Đồng bộ", "Dữ liệu", "Hàng đợi cục bộ, hồ sơ đã gửi và trạng thái kết nối."],
  "sync-details": ["Chi tiết đồng bộ", "Dữ liệu", "Kiểm tra từng nhóm dữ liệu trước khi gửi lại."],
  profile: ["Hồ sơ Crew", "Tài khoản", "Thông tin cá nhân, thiết bị và tùy chọn hiển thị minh họa."]
};

const screenGroups = [
  ["Công việc", [["wo-detail", "Chi tiết nhiệm vụ"], ["receiving", "Tiếp nhận nhiệm vụ"], ["notifications", "Thông báo"]]],
  ["Hiện trường", [["navigation", "Dẫn đường"], ["task-map", "Bản đồ nhiệm vụ"], ["report-defect", "Báo lỗi"], ["field-discovery", "Khảo sát hiện trường"], ["field-review", "Đo và đánh giá"], ["viewfinder", "Chụp bằng chứng"]]],
  ["Sửa chữa", [["progress", "Tiến độ sửa chữa"], ["complete", "Xác nhận hoàn thành"], ["repair-correction", "Yêu cầu sửa lại"], ["execution-timeline", "Nhật ký thực hiện"]]],
  ["Dữ liệu và tài khoản", [["sync", "Đồng bộ"], ["sync-details", "Chi tiết đồng bộ"], ["profile", "Hồ sơ Crew"]]]
];

function workspaceCard(title, body, extra = "") {
  return '<section class="workspace-card panel"><h2>' + title + '</h2>' + body + extra + '</section>';
}

function workspaceButton(label, action, value = "", css = "secondary-button") {
  return actionButton(label, action, css, value ? 'data-value="' + value + '"' : "");
}

function renderScreenPicker() {
  openSheet("Màn hình Crew", '<p>Bản xem thử cục bộ · chọn một màn hình để kiểm tra giao diện 390 px.</p><div class="screen-picker">' +
    screenGroups.map(([title, entries]) => '<section><h3 class="group-title">' + title + '</h3><div class="screen-list">' +
      entries.map(([key, label]) => workspaceButton('<span>' + label + '</span><small>' + key + '</small>', "open-screen", key, "screen-choice")).join("") +
      '</div></section>').join("") +
    '</div>');
}

function workspaceBody(route) {
  const commonTask = '<dl class="key-value"><dt>Mã nhiệm vụ</dt><dd class="mono">FIELD-DEMO-041</dd><dt>Tuyến</dt><dd>Tuyến N3 · Km01+240</dd><dt>Chế độ</dt><dd>Chỉ đo kiểm</dd><dt>Trạng thái</dt><dd><span class="badge" data-tone="info">' + icon("clock") + 'Đang thực hiện</span></dd></dl>';
  switch (route) {
    case "wo-detail": return workspaceCard("Thông tin nhiệm vụ", commonTask, '<div class="workspace-actions">' + workspaceButton("Mở dẫn đường", "open-screen", "navigation", "secondary-button") + workspaceButton("Mở bản đồ", "open-screen", "task-map", "secondary-button") + '</div>') +
      workspaceCard("Checklist bàn giao", '<div class="step-list"><div class="step"><span class="step-mark">1</span><p><strong>Đã nhận online</strong><br>Được phép tiếp tục offline tại hiện trường.</p></div><div class="step pending"><span class="step-mark">2</span><p><strong>Chụp tối thiểu 3 ảnh</strong><br>Gắn trực tiếp với lỗi đang xử lý.</p></div><div class="step pending"><span class="step-mark">3</span><p><strong>Đồng bộ hồ sơ</strong><br>Chờ có mạng để gửi lên máy chủ.</p></div></div>');
    case "receiving": return workspaceCard("Chờ tiếp nhận", '<div class="notice warning"><p><strong>1 gói mới</strong> cần được nhận khi đang online. Sau khi nhận, Crew có thể làm việc offline.</p></div><div class="workspace-actions">' + workspaceButton("Nhận FIELD-DEMO-044", "receive-task", "FIELD-DEMO-044", "secondary-button") + workspaceButton("Từ chối", "reject-task", "FIELD-DEMO-044", "secondary-button") + '</div>');
    case "notifications": return workspaceCard("Mới nhất", '<div class="screen-list"><button type="button" data-action="notification" data-value="supplement"><span><strong>FIELD-DEMO-038</strong><br>Cần bổ sung bằng chứng</span><small>10 phút</small></button><button type="button" data-action="notification" data-value="assignment"><span><strong>FIELD-DEMO-044</strong><br>PM vừa giao nhiệm vụ mới</span><small>Hôm nay</small></button><button type="button" data-action="notification" data-value="sync"><span><strong>Đồng bộ hoàn tất</strong><br>3 hồ sơ đã được gửi</span><small>Hôm qua</small></button></div>');
    case "navigation": return workspaceCard("Đi tới hiện trường", '<div class="map-preview"><span class="map-pin one">A</span><span class="map-pin two">B</span></div><div class="map-legend"><span><i class="dot-pin"></i>Vị trí Crew</span><span>Km01+240 · 2,4 km</span></div><div class="workspace-actions">' + workspaceButton("Mở chỉ đường", "navigation-start", "", "secondary-button") + workspaceButton("Xem bản đồ nhiệm vụ", "open-screen", "task-map", "secondary-button") + '</div>');
    case "task-map": return workspaceCard("Tuyến N3 · 3 lỗi", '<div class="map-preview"><span class="map-pin one" data-pin="041">041</span><span class="map-pin two" data-pin="044">044</span><span class="map-pin three" data-pin="045">045</span></div><div class="map-legend"><span><i class="dot-pin"></i>Lỗi đang xử lý</span><span>Vòng kiểm tra 60 m</span></div><div class="chip-row" style="margin-top:9px"><span class="chip active">3 lỗi</span><span class="chip">10,0 km tuyến</span><span class="chip">1 Crew</span></div><div class="workspace-actions">' + workspaceButton("Mở FIELD-DEMO-041", "detail", "FIELD-DEMO-041", "secondary-button") + '</div>');
    case "report-defect": return workspaceCard("Lỗi mới trong chuyến", '<div class="workspace-field"><label for="new-defect-type">Loại lỗi</label><select id="new-defect-type"><option>Ổ gà nhỏ</option><option>Nứt ngang</option><option>Nứt dọc</option><option>Hư mép tấm</option></select></div><div class="workspace-field"><label for="new-defect-note">Mô tả ngắn</label><textarea id="new-defect-note" placeholder="Ví dụ: ổ gà nhỏ tại mép làn xe"></textarea></div><div class="notice"><p>GPS được lấy tươi tại lúc chụp. Lỗi mới ngoài bán kính 60 m được tạo thành hồ sơ riêng.</p></div><div class="workspace-actions">' + workspaceButton("Lưu lỗi vào chuyến", "save-defect", "", "secondary-button") + '</div>');
    case "field-discovery": return workspaceCard("Khảo sát toàn tuyến", '<div class="metric"><strong>0 / 3</strong><span>lỗi đã ghi nhận trong chuyến</span></div><div class="workspace-field"><label>Ảnh bằng chứng · tối thiểu 3</label><div class="thumb-row"><span class="thumb">Ảnh 1</span><span class="thumb">Ảnh 2</span><span class="thumb">Ảnh 3</span></div></div><div class="workspace-actions">' + workspaceButton("Ghi lỗi mới", "open-screen", "report-defect", "secondary-button") + workspaceButton("Kết thúc chuyến", "finish-survey", "", "secondary-button") + '</div>');
    case "field-review": return workspaceCard("Đo lỗi · FIELD-DEMO-041", '<div class="notice success"><p>Chính sách Fast Track hiện hành đã tải về thiết bị.</p></div><div class="workspace-grid"><div class="workspace-field"><label for="measure-l">Dài (cm)</label><input id="measure-l" type="number" inputmode="decimal" value="80"></div><div class="workspace-field"><label for="measure-w">Rộng (cm)</label><input id="measure-w" type="number" inputmode="decimal" value="45"></div><div class="workspace-field"><label for="measure-d">Sâu (cm)</label><input id="measure-d" type="number" inputmode="decimal" value="8"></div><div class="metric"><strong id="volume-value">0,0288</strong><span>m³ · tự tính L×W×D</span></div></div><div class="notice" style="margin-top:10px"><p>Đạt cả giới hạn dài, rộng, sâu và thể tích thì có thể sửa Fast Track ngay.</p></div><div class="workspace-actions">' + workspaceButton("Tính lại thể tích", "calculate-volume", "", "secondary-button") + workspaceButton("Mở chụp bằng chứng", "open-screen", "viewfinder", "secondary-button") + '</div>');
    case "viewfinder": return workspaceCard("Bằng chứng hiện trường", '<div class="capture-preview">' + icon("camera") + '<span class="sr-only">Khung camera minh họa</span></div><div class="chip-row" style="margin-top:9px"><span class="chip active">Trước sửa · 3 ảnh</span><span class="chip">Sau sửa · 0 ảnh</span></div><div class="thumb-row"><span class="thumb">01</span><span class="thumb">02</span><span class="thumb">03</span></div><div class="workspace-actions">' + workspaceButton("Chụp ảnh", "capture", "", "secondary-button") + workspaceButton("Đổi loại ảnh", "toggle-capture", "", "secondary-button") + '</div>');
    case "progress": return workspaceCard("Gói NORMAL · 3 lỗi", '<div class="workspace-grid"><div class="metric"><strong>2/3</strong><span>lỗi đã xử lý</span></div><div class="metric"><strong>67%</strong><span>tiến độ gói</span></div></div><progress value="2" max="3" aria-label="Tiến độ gói NORMAL"></progress><div class="screen-list" style="margin-top:10px"><button type="button" data-action="open-screen" data-value="complete"><span><strong>041 · Nứt tấm</strong><br>Đã có ảnh sau sửa</span><small>Đạt</small></button><button type="button" data-action="open-screen" data-value="complete"><span><strong>044 · Ổ gà nhỏ</strong><br>Fast Track</span><small>Đang làm</small></button><button type="button" data-action="open-screen" data-value="repair-correction"><span><strong>045 · Hư mép</strong><br>PM yêu cầu sửa lại</span><small>Cần làm lại</small></button></div>');
    case "complete": return workspaceCard("Xác nhận FIELD-DEMO-041", '<div class="notice success"><p>Ảnh trước sửa được giữ lại từ cùng phiên đo.</p></div><div class="thumb-row"><span class="thumb">Trước 1</span><span class="thumb">Trước 2</span><span class="thumb">Trước 3</span><span class="thumb">Sau 1</span><span class="thumb">Sau 2</span><span class="thumb">Sau 3</span></div><dl class="key-value" style="margin-top:11px"><dt>GPS hiện tại</dt><dd>10.7812, 106.6284 · lệch 18 m</dd><dt>Trạng thái</dt><dd><span class="badge" data-tone="success">' + icon("check") + 'Đủ bằng chứng</span></dd></dl><div class="workspace-actions">' + workspaceButton("Gửi xác nhận cục bộ", "submit-complete", "", "secondary-button") + '</div>');
    case "repair-correction": return workspaceCard("PM yêu cầu làm lại", '<div class="notice warning"><p><strong>FIELD-DEMO-045</strong> · Ảnh sau sửa chưa thể hiện đủ mép tấm. Chụp lại 3 ảnh sau sửa tại lỗi gốc.</p></div><div class="workspace-actions">' + workspaceButton("Mở lỗi và chụp lại", "open-screen", "viewfinder", "secondary-button") + workspaceButton("Xem nhật ký", "open-screen", "execution-timeline", "secondary-button") + '</div>');
    case "execution-timeline": return workspaceCard("Dòng thời gian", '<div class="step-list"><div class="step"><span class="step-mark">✓</span><p><strong>07:12 · Nhận nhiệm vụ</strong><br>Nhận online bởi CREW-017.</p></div><div class="step"><span class="step-mark">✓</span><p><strong>08:04 · Bắt đầu đo</strong><br>GPS tươi, độ chính xác 9 m.</p></div><div class="step"><span class="step-mark">✓</span><p><strong>08:17 · Lưu ảnh offline</strong><br>3 ảnh trước sửa đã vào hàng đợi.</p></div><div class="step pending"><span class="step-mark">4</span><p><strong>Chờ đồng bộ</strong><br>Không chặn thao tác hiện trường.</p></div></div>');
    case "sync": return workspaceCard("Tình trạng thiết bị", '<div class="notice success"><p><strong>Đang offline</strong> · Hồ sơ được giữ an toàn trên thiết bị và sẽ gửi khi có mạng.</p></div><div class="workspace-grid"><div class="metric"><strong>4</strong><span>mục chờ gửi</span></div><div class="metric"><strong>2</strong><span>chính sách đã tải</span></div></div><div class="workspace-actions">' + workspaceButton("Xem hàng đợi", "open-screen", "sync-details", "secondary-button") + workspaceButton("Thử đồng bộ", "sync-now", "", "secondary-button") + '</div>');
    case "sync-details": return workspaceCard("Hàng đợi cục bộ", '<div class="screen-list"><button type="button" data-action="sync-item" data-value="photos"><span><strong>FIELD-DEMO-041</strong><br>6 ảnh · 1 phép đo</span><small>Chờ mạng</small></button><button type="button" data-action="sync-item" data-value="defect"><span><strong>Lỗi mới · 01</strong><br>3 ảnh khảo sát</span><small>Nháp</small></button><button type="button" data-action="sync-item" data-value="policy"><span><strong>Fast Track v1.4</strong><br>Đã tải khi nhận việc</span><small>Đã lưu</small></button></div><div class="workspace-actions">' + workspaceButton("Gửi lại khi có mạng", "sync-now", "", "secondary-button") + '</div>');
    case "profile": return workspaceCard("Nguyễn Văn Minh", '<dl class="key-value"><dt>Mã Crew</dt><dd class="mono">CREW-017</dd><dt>Vai trò</dt><dd>REPAIR_CREW</dd><dt>Thiết bị</dt><dd>Thiết bị minh họa · Android</dd></dl>', '<div class="switch-row"><span>Giao diện tối</span><button type="button" class="switch on" data-action="theme" aria-label="Đổi giao diện"></button></div><div class="workspace-actions">' + workspaceButton("Mở đồng bộ", "open-screen", "sync", "secondary-button") + workspaceButton("Trợ giúp", "open-screen", "notifications", "secondary-button") + '</div>');
    default: return workspaceCard("Màn hình minh họa", '<p>Chưa có nội dung cho màn hình này.</p>');
  }
}

function renderWorkspace(route) {
  const meta = screenRegistry[route] || ["Màn hình Crew", "Mẫu", ""];
  byId("workspace").innerHTML = '<div class="workspace-head"><div class="workspace-nav">' + backButton() + '<button type="button" class="demo-label" data-action="screen-picker">Màn hình</button></div><div class="workspace-title-block"><p class="screen-kicker">' + meta[1] + '</p><h1 id="workspace-title" tabindex="-1">' + meta[0] + '</h1></div></div><p class="detail-note" style="margin:-3px 0 11px">' + meta[2] + ' · dữ liệu minh họa</p><div class="workspace-stack">' + workspaceBody(route) + '</div>';
}

function renderContents() {
  renderHome();
  renderTasks();
  if (screenRegistry[state.current.screen]) renderWorkspace(state.current.screen);
}

function show(next, push = true) {
  const current = state.current;
  if (push && (current.screen === "home" || current.screen === "tasks")) state.scroll[current.screen] = window.scrollY;
  if (push) history.pushState(next, "");
  state.current = next;
  document.body.classList.toggle("immersive", ["viewfinder", "task-map"].includes(next.screen));
  if (next.screen === "detail") renderDetail(next.id);
  if (next.screen === "handoff") renderHandoff(next.key);
  if (screenRegistry[next.screen]) renderWorkspace(next.screen);
  const visibleScreen = screenRegistry[next.screen] ? "workspace" : next.screen;
  for (const el of main.querySelectorAll(".screen")) el.hidden = el.id !== visibleScreen;
  const active = next.screen === "detail" || next.screen === "handoff" || screenRegistry[next.screen]
    ? (next.screen === "sync" || next.screen === "sync-details" ? "sync" : next.screen === "profile" ? "profile" : next.from === "home" ? "home" : "tasks")
    : next.screen;
  for (const control of document.querySelectorAll(".dock button")) {
    if (control.dataset.value === active) control.setAttribute("aria-current", "page");
    else control.removeAttribute("aria-current");
  }
  const previousRow = !push && current.screen === "detail" && next.screen === current.from
    ? byId(next.screen).querySelector('[data-value="' + current.id + '"]')
    : null;
  (previousRow || byId(next.screen + "-title") || byId("workspace-title"))?.focus({ preventScroll: true });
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
  "screen-picker": renderScreenPicker,
  "open-screen"(button) {
    const route = button.dataset.value;
    if (!screenRegistry[route]) return;
    if (sheet.open) sheet.close();
    show({ screen: route, from: state.current.screen === "workspace" ? "tasks" : state.current.screen });
  },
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
    else if (screenRegistry[key]) show({ screen: key, from: key === "sync" || key === "profile" ? key : "tasks" });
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
  "receive-task"() { announce("Đã nhận nhiệm vụ online · có thể làm offline"); renderWorkspace("receiving"); },
  "reject-task"() { announce("Đã ghi nhận từ chối nhiệm vụ minh họa"); renderWorkspace("receiving"); },
  notification(button) { announce("Đã mở thông báo " + button.dataset.value); button.classList.add("is-read"); },
  "navigation-start"() { announce("Đang mở chỉ đường minh họa đến Km01+240"); },
  "save-defect"() { announce("Đã lưu lỗi mới vào chuyến khảo sát cục bộ"); renderWorkspace("field-discovery"); },
  "finish-survey"() { announce("Đã kết thúc chuyến khảo sát · 0 lỗi mới"); },
  "calculate-volume"() {
    const l = Number(byId("measure-l")?.value || 0), w = Number(byId("measure-w")?.value || 0), d = Number(byId("measure-d")?.value || 0);
    const value = (l * w * d / 1000000).toFixed(4).replace(".", ",");
    if (byId("volume-value")) byId("volume-value").textContent = value;
    announce("Đã tính thể tích " + value + " mét khối");
  },
  capture() { announce("Đã chụp ảnh minh họa · đủ 3 ảnh cho nhóm đang chọn"); },
  "toggle-capture"(button) { button.textContent = button.textContent.includes("Sau") ? "Đổi loại ảnh" : "Đang chụp sau sửa"; announce("Đã chuyển nhóm ảnh"); },
  "submit-complete"() { announce("Hồ sơ hoàn thành đã vào hàng đợi đồng bộ cục bộ"); },
  "sync-now"() { announce("Chưa có mạng · hồ sơ vẫn được giữ trong hàng đợi"); },
  "sync-item"(button) { announce("Đã mở mục " + button.dataset.value + " trong hàng đợi"); },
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
