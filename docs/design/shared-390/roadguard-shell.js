"use strict";

/* RoadGuard Mobile 390 px · Shared UI Shell & Component Primitives.
   Extracted verbatim from approved Crew 1b35a5a (RoadGuard-Crew-Preview-390.html).
   Every role preview (Crew, Drone, Reporter, Auth) should use these helpers directly
   so typography, spacing, sheets, receiving lists, filters, Sync, and Profile stay 1:1. */

const RG = (() => {
  const ICONS = {
    home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
    list: "M9 5h10v16H5V5h4m0 0V3h6v4H9V5m0 7h6m-6 4h6",
    drone: "M4 8h4m8 0h4M6 6v4m12-4v4M9 12h6l2 4H7l2-4Zm-2 0L5 8m12 4 2-4M9 16l-2 3m8-3 2 3",
    sync: "M20 7v4h-4m4 0a8 8 0 0 0-14-4L4 10m0 7v-4h4m-4 0a8 8 0 0 0 14 4l2-3",
    person: "M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 21v-2a7 7 0 0 1 14 0v2Z",
    bell: "M10 20a2 2 0 0 0 4 0M6 9a6 6 0 1 1 12 0v4l2 3H4l2-3V9Z",
    grid: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z",
    back: "M15 6l-6 6 6 6",
    left: "m15 6-6 6 6 6",
    right: "m9 6 6 6-6 6",
    close: "m6 6 12 12M18 6 6 18",
    search: "m16 16 4 4m-2-9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
    refresh: "M20 5v5h-5m5 0a8 8 0 1 0 0 5",
    filter: "M4 7h16m-16 5h16m-16 5h16M8 5v4m8 1v4m-6 1v4",
    inbox: "M4 15 6 5h12l2 10v5H4v-5Zm0 0h5l1 2h4l1-2h5",
    video: "M3 7h12v10H3V7Zm12 3 6-3v10l-6-3v-4Z",
    camera: "M4 7h4l2-2h4l2 2h4v13H4V7Zm11 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    upload: "M12 16V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2",
    check: "m5 12 4 4L19 6",
    checkCircle: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6",
    clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    calendar: "M4 6h16v14H4V6Zm4-3v5m8-5v5M4 10h16",
    alert: "m12 4 9 16H3l9-16Zm0 6v4m0 3v.1",
    info: "M12 11v5m0-8v.1m9 3.9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    pin: "M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    map: "M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Zm6-2.5v13.5m6-11V20",
    expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    arrow: "m3 10 18-7-7 18-3-8-8-3Z",
    wifi: "M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01",
    offline: "M2 2l20 20M3 8a16 16 0 0 1 2-1m4-2a16 16 0 0 1 12 3M6 12a10 10 0 0 1 3-1.5M15 10a9 9 0 0 1 3 2m-9 4a5 5 0 0 1 6 0m-3 4h.01",
    cloudUp: "M6 17a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 17h-1M12 21V10m-4 4 4-4 4 4",
    cloudDone: "M7 18H6a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 18h-1m-9-3 2.5 2.5 5-5",
    pencil: "m15 5 4 4M4 20l5-1L21 7l-4-4L5 15zM14 20h7",
    saved: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4m-4 4h4m6-4h4m-4 4h4",
    mail: "M3 5h18v14H3zM3 6l9 7 9-7",
    phone: "M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-4l-5-2-2 2a15 15 0 0 1-6-6l2-2-2-5z",
    portrait: "M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
    plus: "M12 5v14M5 12h14",
    plusCircle: "M12 8v8m-4-4h8m5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    flask: "M9 3h6m-5 0v6l-5 8a2 2 0 0 0 2 4h10a2 2 0 0 0 2-4l-5-8V3M8 14h8",
    moon: "M20.8 15.4A9 9 0 0 1 8.6 3.2a9 9 0 1 0 12.2 12.2Z",
    file: "M6 3h8l4 4v14H6V3Zm8 0v5h4m-9 4h6m-6 4h6",
    lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5V11Z",
    star: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"
  };

  const esc = v => String(v ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  const icon = name =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ICONS.info}"/></svg>`;

  const badge = (tone, iconName, label) =>
    `<span class="badge" data-tone="${esc(tone)}">${icon(iconName)}<span>${esc(label)}</span></span>`;

  const line = (label, valueHtml) =>
    `<div class="line"><span>${esc(label)}</span><strong>${valueHtml}</strong></div>`;

  const note = (tone, iconName, bodyHtml) =>
    `<div class="repair-note"${tone ? ` data-tone="${esc(tone)}"` : ""}>${icon(iconName)}<span>${bodyHtml}</span></div>`;

  const emptyState = (title, copy, ctaHtml = "") =>
    `<section class="empty-state panel"><h3>${esc(title)}</h3><p>${esc(copy)}</p>${ctaHtml}</section>`;

  const hydrateIcons = (root = document) => {
    root.querySelectorAll("[data-icon]").forEach(el => {
      const name = el.getAttribute("data-icon");
      if (!name) return;
      const b = el.querySelector("b");
      el.innerHTML = icon(name);
      if (b) el.appendChild(b);
    });
  };

  /* Exact 1:1 Crew screen picker sheet (2-col .choices grid + .pair Dữ liệu / Sáng tối) */
  const screenPickerHtml = ({ countText, groups }) => `
    <p class="hint">${esc(countText)}</p>
    <div class="pair">
      <button type="button" class="secondary-button" data-action="open-scenarios">${icon("flask")} Dữ liệu</button>
      <button type="button" class="secondary-button" data-action="toggle-theme-switch">${icon("moon")} Sáng / tối</button>
    </div>
    ${groups.map(([title, items]) => `<h3>${esc(title)}</h3><div class="choices">${items.map(([lbl, act, val]) =>
      `<button type="button" class="choice" data-action="${esc(act)}" data-value="${esc(val)}">${esc(lbl)}</button>`
    ).join("")}</div>`).join("")}`;

  /* Exact 1:1 Crew Data Scenarios sheet */
  const scenariosSheetHtml = ({ scenarios, currentScenario, isLarge, offline, webglOff }) => `
    <p class="hint">Chỉ thay đổi trạng thái bản mẫu trên máy. Không gọi API thật.</p>
    <div class="scenario-options">
      ${scenarios.map(([k, lbl]) =>
        `<button type="button" class="secondary-button" data-action="set-scenario" data-value="${esc(k)}" aria-pressed="${currentScenario === k}">${esc(lbl)}</button>`
      ).join("")}
    </div>
    <h3>Hiển thị & mạng</h3>
    <div class="pair">
      <button type="button" class="secondary-button" data-action="set-font" data-value="${isLarge ? "100" : "150"}">Cỡ chữ ${isLarge ? "100%" : "150%"}</button>
      <button type="button" class="secondary-button" data-action="toggle-offline">${offline ? "Bật mạng" : "Thử mất mạng"}</button>
    </div>
    <div class="pair">
      ${webglOff !== undefined ? `<button type="button" class="secondary-button" data-action="toggle-webgl">${webglOff ? "Bật WebGL" : "Lỗi WebGL"}</button>` : "<span></span>"}
      <button type="button" class="plain" data-action="reset-all">Đặt lại mẫu</button>
    </div>`;

  /* Exact 1:1 Crew Filter sheet (<form id="filter-form"> + native <select> + .sheet-actions) */
  const filterFormHtml = fields => `<form id="filter-form">
    ${fields.map(f => `<label class="sheet-field">${esc(f.label)}
      <select name="${esc(f.name)}">
        ${f.options.map(([v, l]) => `<option value="${esc(v)}"${v === f.value ? " selected" : ""}>${esc(l)}</option>`).join("")}
      </select>
    </label>`).join("")}
    <div class="sheet-actions">
      <button class="sheet-button primary" type="submit">Áp dụng</button>
      <button type="button" class="sheet-button" data-action="clear-filters">Đặt lại</button>
    </div>
  </form>`;

  /* Exact 1:1 Crew Receiving list sheet (sorted earliest-deadline first, .task-choice.first-choice) */
  const receivingListHtml = ({ hintText, items, offline, emptyText, emptyAction }) => {
    if (!items.length) {
      return `<p class="hint">${esc(emptyText)}</p>${emptyAction || ""}`;
    }
    return `<p class="hint">${esc(hintText)}</p>` +
      items.map((it, i) => `<button type="button" class="task-choice${i === 0 ? " first-choice" : ""}" data-action="${esc(it.action)}" data-value="${esc(it.value)}">
        <span class="row-meta"><strong class="task-code mono">${esc(it.code)}</strong>${it.badgeHtml}</span>
        <strong>${esc(it.title)}</strong>
        <span class="choice-place">${esc(it.place)}</span>
        <span class="row-meta choice-meta"><span>${icon("clock")}${esc(it.meta)}</span>${icon("right")}</span>
      </button>`).join("") +
      `<button type="button" class="plain" data-action="toggle-offline">${offline ? "Bật mạng mô phỏng" : "Thử mất mạng"}</button>`;
  };

  /* Exact 1:1 Crew Active Filters bar + single deduplicated "Xóa bộ lọc" rule */
  const activeFiltersHtml = labels => `
    <div class="active-filters"${labels.length ? "" : " hidden"}>
      ${labels.map(f => `<span class="badge">${esc(f)}</span>`).join("")}
      ${labels.length ? `<button type="button" class="text-button" data-action="clear-filters">Xóa bộ lọc</button>` : ""}
    </div>`;

  /* Exact 1:1 Crew Sync screen shell */
  const syncScreenHtml = ({ online, tone, emblemIcon, title, noteText, entries, referenceCardHtml, demoLabel = "Thử trạng thái đồng bộ" }) => `
    <section class="panel sync-overview">
      <div class="sync-intro" data-tone="${esc(tone)}" role="status">
        <span class="sync-emblem">${icon(emblemIcon)}</span>
        <div>
          <span class="badge" data-tone="${online ? "success" : "warning"}">${icon(online ? "wifi" : "offline")}${online ? "Có mạng" : "Ngoại tuyến"}</span>
          <h2>${esc(title)}</h2>
        </div>
      </div>
      <p class="hint">${esc(noteText)}</p>
      ${entries.map(e => `<button type="button" class="item sync-entry" data-action="${esc(e.action)}">
        <span class="glyph">${icon(e.icon)}</span>
        <span class="grow"><b>${esc(e.title)}</b><small>${esc(e.sub)}</small></span>
        <span class="local-count">${e.count}</span>${icon("right")}
      </button>`).join("")}
    </section>
    ${referenceCardHtml || ""}
    <div class="sync-tools">
      <button type="button" class="plain" data-action="sync-demo">${icon("flask")}${esc(demoLabel)}</button>
      <p class="hint">Bản mẫu lưu tạm trên máy đến khi tải lại trang.</p>
    </div>`;

  /* Exact 1:1 Crew Profile screen shell */
  const profileScreenHtml = ({ coverSvg, portraitHtml, fullName, roleLabel, statusLabel, stats, username, email, phone, phoneConfirmed, dark, syncLabel, syncRoute = "sync" }) => `
    <section class="panel profile-hero">
      ${coverSvg}
      <div class="profile-controls">
        <button type="button" class="profile-avatar" data-action="portrait" aria-label="Xem và chỉnh sửa ảnh đại diện">
          ${portraitHtml}<span>${icon("camera")}</span>
        </button>
        <button type="button" class="edit-account" data-action="edit-profile">${icon("pencil")}Sửa hồ sơ</button>
      </div>
      <div class="profile-name">
        <h2>${esc(fullName)}</h2>
        <div>
          <span>${esc(roleLabel)}</span>
          <span class="profile-status">${esc(statusLabel)}</span>
        </div>
      </div>
      <div class="profile-stats" role="group" aria-label="Thống kê công việc">
        ${stats.map((s, i) => `<button type="button" class="profile-stat" data-action="profile-bucket" data-value="${i}"><span>${icon(s.icon)}<b>${s.count}</b></span>${esc(s.title)}</button>`).join("")}
      </div>
    </section>
    <section class="panel profile-info" aria-label="Thông tin cá nhân">
      <div class="contact-row"><span class="glyph">${icon("person")}</span><div><small>Tên đăng nhập</small><b>${esc(username)}</b></div></div>
      <div class="contact-row"><span class="glyph">${icon("mail")}</span><div><small>Email đăng nhập</small><b>${esc(email)}</b></div></div>
      <button type="button" class="contact-row${phone ? "" : " missing-phone"}" data-action="profile-phone">
        <span class="glyph">${icon("phone")}</span>
        <span class="grow"><small>${phone ? "Điện thoại · " + (phoneConfirmed ? "Đã xác minh" : "Chưa xác minh") : "Điện thoại"}</small><b>${phone ? esc(phone) : "Thêm số điện thoại"}</b></span>
        ${icon(phone ? "right" : "plus")}
      </button>
    </section>
    <section class="panel profile-settings" aria-label="Tùy chọn">
      <button type="button" class="item" id="profile-theme" role="switch" aria-checked="${dark}" data-action="toggle-theme-switch">
        <span class="glyph">${icon("moon")}</span>
        <span class="grow"><b>Chế độ tối</b></span>
        <span class="theme-switch"></span>
      </button>
      <button type="button" class="item" data-action="nav" data-value="${esc(syncRoute)}">
        <span class="glyph">${icon("sync")}</span>
        <span class="grow"><b>Đồng bộ</b></span>
        <small>${esc(syncLabel)}</small>
        ${icon("right")}
      </button>
    </section>`;

  /* Exact 1:1 Crew .prep-list vertical stepper (done | current | warn | danger | pending) */
  const stepperHtml = (steps, ariaLabel = "Tiến trình xử lý") => {
    const iconFor = st => st === "done" ? "checkCircle" : st === "danger" || st === "warn" ? "alert" : st === "current" ? "clock" : "file";
    return `<ol class="prep-list" aria-label="${esc(ariaLabel)}">${steps.map(s =>
      `<li data-state="${esc(s.state || "pending")}"${s.state === "current" ? ' aria-current="step"' : ""}>
        ${icon(iconFor(s.state))}
        <span class="prep-step-copy"><b>${esc(s.title)}</b>${s.sub ? `<small>${esc(s.sub)}</small>` : ""}</span>
      </li>`
    ).join("")}</ol>`;
  };

  return {
    ICONS, esc, icon, badge, line, note, emptyState, hydrateIcons,
    screenPickerHtml, scenariosSheetHtml, filterFormHtml, receivingListHtml,
    activeFiltersHtml, syncScreenHtml, profileScreenHtml, stepperHtml
  };
})();
