# RoadGuard Mobile 390 px · Bộ Layout & Component Dùng Chung

Tài liệu này rút trực tiếp từ chuẩn đã duyệt [RoadGuard-Crew-Preview-390.html](../crew-390/README.md) (`1b35a5a`, `crew-390/preview.css`). Mọi bản preview mới (Drone, Reporter, Auth hoặc màn Crew mới) **nạp trực tiếp** [roadguard-390.css](roadguard-390.css) và tái sử dụng đúng cấu trúc DOM/class bên dưới — **không tự viết lại CSS** cho thẻ, badge, nút, lịch, sheet, Đồng bộ hay Hồ sơ.

---

## 1. Khung trang, khoảng cách và tỷ lệ chuẩn (390 × 844)

| Thành phần | Thông số chuẩn trong `roadguard-390.css` | Ghi chú sử dụng |
| --- | --- | --- |
| Khung ứng dụng `.app` | `max-width: 390px`, `padding: 0 16px` (vùng nội dung `358px`) | Một vùng cuộn dọc chính; `main` có `padding-bottom: var(--dock-room)` (`108px + safe-area`). |
| Header `.topbar` | `padding: max(16px, safe-area) 0 14px`, `gap: 8px` | Trái: nút Back (chỉ trang con) + `.identity` (`h1` 22/700 + `#subhead` 13/400 `margin-top: 4px`). Phải: tối đa 2 `.icon-button` 48×48. |
| Nhịp dọc giữa các khối | `.screen-stack`, `.results`, `.block`, `#workspace`, `#sheet-content` đều `display: grid; gap: 10px` | Không cộng `margin-top` tùy tiện giữa các `.panel`; dùng grid `gap: 10px` làm chuẩn. |
| Thẻ chính `.panel` | `border-radius: 22px`, `border: 1px solid var(--line)`, `box-shadow: var(--shadow)` | Thẻ có nội dung đơn dùng `.panel.block` (`padding: 15px`, `gap: 12px`). |
| Dòng công việc `.task-row` | `border-radius: 20px`, `padding: 12px`, `gap: 14px` | Trái: `.task-visual` (`72×78px`, `border-radius: 15px`, icon phụ `29×29px` góc dưới phải). Phải: `.task-info` (`gap: 5px`). |
| Badge trạng thái `.badge` | `border-radius: 999px`, `padding: 4px 8px`, `gap: 4px`, icon `13px`, chữ `12/600` | Dùng `data-tone="success" | "warning" | "danger" | "info" | "neutral"`. **Không tự tạo class `.chip` riêng.** |
| Nút bấm | Tối thiểu `48×48px`, bo tròn `999px` (hoặc `16px` trong `.quick-link`, `.repair-actions`) | Nút chính: `.primary`. Nút phụ: `.secondary-button`. Nút chữ: `.text-button` / `.plain`. |
| Thanh dưới `.dock` | `width: min(366px, 100% - 24px)`, `bottom: max(8px, safe-area)`, `border-radius: 16px`, `padding: 4px` | 4 tab đều nhau, mỗi tab `min-height: 52px`, icon `21px`, nhãn `12/600`, tab chọn dùng `aria-current="page"`. |
| Bottom Sheet `dialog#sheet` | `width: min(370px, 100% - 20px)`, `border-radius: 26px`, `padding: 0 18px 18px`, `max-height: 89dvh` | `.sheet-top` cố định (`position: sticky; top: 0`), tiêu đề `20/700`, nội dung `#sheet-content` cuộn bên dưới. |

---

## 2. Sáu cỡ chữ cố định (tuyệt đối không thêm cỡ lẻ)

| Biến CSS | Cỡ tại 100% | Dùng cho |
| --- | --- | --- |
| `--type-title` | `22px` (`1.375rem`) | `h1` tiêu đề trang (`700`), số tiến độ lớn ở Trang chủ |
| `--type-sheet` | `20px` (`1.25rem`) | Tiêu đề sheet, tiêu đề `.sync-intro h2`, tên `.profile-name h2` (`700`) |
| `--type-section` | `16px` (`1rem`) | `h2` nhóm (`600`), `.task-title` (`650`), ô `input`/`select` (`400`) |
| `--type-body` | `14px` (`.875rem`) | Thân bài (`400`), nút bấm (`600`), `.task-code` (`700`, `--mono`) |
| `--type-meta` | `13px` (`.8125rem`) | `#subhead`, `.hint`, `small`, `.task-location`, `.deadline`, nhãn dòng `.line > span` |
| `--type-label` | `12px` (`.75rem`) | `.badge`, nhãn `.dock`, nhãn `.day`, số đếm nhỏ |

---

## 3. Các mẫu DOM chuẩn cần tái sử dụng trực tiếp

### A. Trang chủ (`.agenda` + `.calendar` + `.quick-links`)
```html
<section class="panel agenda">
  <div id="agenda-progress">
    <div class="agenda-overview">
      <h2>Tiến độ hôm nay</h2>
      <div><b>1/3</b><span>hoàn tất</span></div>
      <progress value="1" max="3"></progress>
    </div>
    <!-- Minh họa SVG riêng của vai trò, width: 51% bên phải -->
  </div>
  <div class="summary">
    <button class="stat" aria-pressed="false"><b><!-- icon + số --></b><span>Nhãn</span></button>
  </div>
</section>

<section class="calendar panel">
  <div class="section-top">
    <h2>Tháng 12/2026</h2>
    <div class="week-actions">
      <button class="text-button">Hôm nay</button>
      <button class="icon-button" aria-label="Tuần trước">…</button>
      <button class="icon-button" aria-label="Tuần sau">…</button>
    </div>
  </div>
  <div class="week">
    <!-- Dùng .weekday + .weekday-short + .number để tự co gọn khi chữ 150% -->
    <button class="day has-due" aria-pressed="true">
      <span class="weekday">Thứ 2</span><span class="weekday-short">T2</span>
      <span class="number">14</span>
    </button>
  </div>
</section>
```

### B. Danh sách có tìm kiếm, lọc và phân nhóm
```html
<div id="task-inbox">
  <button class="intake"><span class="glyph">…</span><span class="grow"><b>2 chờ nhận</b><small>…</small></span><!-- right icon --></button>
</div>
<div class="search-controls">
  <label class="search-field"><!-- search icon --><input type="search" placeholder="Tìm…"></label>
  <button class="icon-button control" aria-label="Tải lại">…</button>
  <button class="icon-button control" aria-label="Bộ lọc">…</button>
</div>
<div class="segments" role="group">
  <button aria-pressed="true">Đang mở</button>
  <button aria-pressed="false">Hoàn thành</button>
  <button aria-pressed="false">Khác</button>
</div>
```

### C. Chi tiết có bản đồ + danh sách chặng/mục gộp trong 1 thẻ (`.repair-overview` + `.repair-list`)
Thay vì tách nhiều thẻ nổi nặng nề cho từng mục con, gộp các dòng con vào **một** `section.panel.repair-list` với đường kẻ mảnh giữa các `.repair-row`:
```html
<section class="panel repair-overview">
  <div class="repair-map">
    <div id="role-map" class="map-canvas"></div>
    <span class="repair-place"><!-- pin + tên tuyến --></span>
    <button class="repair-expand"><!-- expand + Bản đồ --></button>
  </div>
  <div class="repair-stats">
    <div class="row-meta"><span class="mono task-code">DRN-021</span><span class="badge" data-tone="danger">Cần nộp bù</span></div>
    <strong>Tên tuyến…</strong>
    <div class="repair-note"><!-- alert + lý do thiếu độ phủ --></div>
  </div>
</section>

<section class="panel repair-list">
  <button class="repair-row" data-state="warning">
    <span class="repair-symbol"><!-- icon --></span>
    <span class="repair-copy">
      <span class="row-meta"><strong>Chặng 3 · Km6 → Km9</strong><span class="badge" data-tone="danger">Cần bổ sung</span></span>
      <small>Dải S1-R · Thiếu Km7+200 – Km7+450</small>
    </span>
    <!-- right icon -->
  </button>
</section>
```

### D. Màn hình Đồng bộ (`.sync-overview` + `.policy-preview` + `.sync-tools`)
- Dùng nguyên `section.panel.sync-overview` (`.sync-intro[data-tone]` + `.sync-emblem` + `.badge[data-tone]` + `.item.sync-entry`).
- Thẻ tham khảo bên dưới dùng `section.panel.policy-preview` (đổi nội dung đúng vai trò: Crew là Chính sách Fast Track, Drone là Tiêu chuẩn bay & độ phủ, Reporter là Quy tắc bằng chứng).
- Cuối màn là `.sync-tools` với nút `.plain` (`Thử trạng thái đồng bộ`).

### E. Màn hình Hồ sơ (`.profile-hero` + `.profile-info` + `.profile-settings`)
- Dùng nguyên `section.panel.profile-hero` (`.profile-cover` SVG phong cảnh, `.profile-controls` gồm `.profile-avatar` + `.edit-account`, `.profile-name` + `.profile-status`, `.profile-stats` 3 cột).
- Thông tin tài khoản dùng `section.panel.profile-info` với các `.contact-row`.
- Cài đặt dùng `section.panel.profile-settings` với `.theme-switch` (`role="switch"`) và lối tắt `Đồng bộ`.
- Form sửa hồ sơ trong sheet dùng `<form class="account-form">` để tự động ăn kiểu input/validation/spacing chuẩn.

---

## 4. Cách gắn vào một thư mục preview mới

1. Bắt đầu từ [template.html](template.html): nạp `../shared-390/roadguard-390.css` trước, sau đó nạp `role.css` (chỉ chứa phần đặc thù vai trò, giữ gọn dưới ~50 dòng), và nạp `../shared-390/roadguard-shell.js` (`RG.*`) để tái sử dụng trực tiếp: `RG.screenPickerHtml`, `RG.scenariosSheetHtml`, `RG.filterFormHtml`, `RG.receivingListHtml`, `RG.activeFiltersHtml`, `RG.syncScreenHtml`, `RG.profileScreenHtml`, `RG.badge`, `RG.line`, `RG.note`, `RG.emptyState`.
2. Trong `serve.py` và `pack.cjs`: ánh xạ thêm `../shared-390/roadguard-390.css` và `../shared-390/roadguard-shell.js` để cả server cục bộ lẫn file HTML độc lập offline đều nhúng đúng bộ dùng chung.
3. Tuyệt đối không tạo lại class CSS trùng lặp (`.chip`, `.primary-cta`, `.secondary-cta`, `.select-option`, `.notice-box`) và không chép đè `roadguard-390.css` vào thư mục từng vai trò.

### F. Menu chọn màn hình mẫu (`Màn hình <Vai trò>`) & Sheet `Dữ liệu`
Khớp đúng `studio.js` trong `RoadGuard-Crew-Preview-390.html` (tiêu đề 1 dòng, hàng `.pair` 2 nút pill đầu sheet, sau đó nhóm `<h3>` + lưới 2 cột `.choices` / `.choice`):
```html
<p class="hint">16 mục minh họa · Tải lại để bắt đầu lại.</p>
<div class="pair">
  <button class="secondary-button" data-action="scenarios"><!-- flask --> Dữ liệu</button>
  <button class="secondary-button" data-action="toggle-theme-switch"><!-- moon --> Sáng / tối</button>
</div>
<h3>Tổng quan</h3>
<div class="choices">
  <button class="choice" data-action="jump-screen" data-value="home">Trang chủ</button>
  <button class="choice" data-action="jump-screen" data-value="missions">Khảo sát</button>
</div>
```
- **Không dùng danh sách dọc 1 cột có mũi tên `>`** cho menu chọn màn hình.
- Các kịch bản dữ liệu (`Đầy đủ`, `Đang tải`, `Rỗng`, `Lỗi mạng`, `Lỗi 403`, `Cỡ chữ 100/150%`, `Mất mạng`, `Lỗi WebGL`) đặt riêng trong sheet **Dữ liệu** (mở từ nút `Dữ liệu` ở trên) bằng `.scenario-options`.

### G. Sheet Nhận việc / Nhận chuyến (`receiving`) & Sheet Bộ lọc (`#filter-form`)
- **Nhận việc / Nhận chuyến:** Không mở thẳng vào 1 bản ghi. Luôn mở sheet danh sách các mục chờ nhận **xếp theo hạn gần nhất lên đầu** (`dueAt` tăng dần, chưa có hạn xếp cuối), dùng `.task-choice` (thẻ đầu tiên gắn `.first-choice`), chạm vào mới mở chi tiết bản ghi đó.
- **Bộ lọc:** Dùng `<form id="filter-form">` với thẻ `<select>` chuẩn (`appearance: base-select`, `border-radius: 15px`, `min-height: 48px`) bọc trong `<label class="sheet-field">`, cuối form là `<div class="sheet-actions">` gồm nút `Áp dụng` (`.sheet-button.primary`) và `Đặt lại` (`.sheet-button`).
- **Quy chuẩn không trùng nút `Xóa bộ lọc`:** Khi thanh `.active-filters` đang hiện nút `Xóa bộ lọc`, thẻ trạng thái rỗng `.empty-state` bên dưới **không** lặp lại nút `Xóa bộ lọc` thứ hai (chỉ hiện trong `.empty-state` khi lọc thuần bằng ô tìm kiếm và `.active-filters` đang ẩn).
- **Danh sách nhiệm vụ / chuyến bay:** Luôn bọc trong `<ul class="task-list"><li><button class="task-row panel">...` với `<strong class="task-code mono">`, `<span class="task-title">`, `<span class="task-location">`, `<span class="deadline">`, `<span class="assigned-label">` và tiêu đề nhóm `<h3 class="group-title">`.

### H. Tiến trình trạng thái (Timeline / Stepper — `RG.stepperHtml`)
- Dùng `<ol class="prep-list">` thông qua `RG.stepperHtml(steps, ariaLabel)` với 5 trạng thái màu chuẩn: `data-state="done" | "current" | "warn" | "danger" | "pending"`.
- Mọi bước trong timeline phải ánh xạ 1:1 từ trạng thái thật của BE (ví dụ Reporter theo `routingStatus` + `supplementRequest` + `complete` từ M12/M13; Drone theo tiến độ chuyến M17/M18/M19 và trạng thái từng chặng), không tự chế bước trung gian không có nguồn BE.

### I. Bản đồ, chế độ Vệ tinh và phân tách theo vai trò
- Mọi màn có bản đồ đều có nút pill nổi `.map-layer-toggle` chuyển tức thì giữa **Bản đồ** (OpenStreetMap) và **Vệ tinh** (Esri World Imagery) qua `setLayoutProperty`, giữ nguyên mức zoom, tâm bản đồ và các pin.
- Khung bản đồ nhúng (`.map-frame`, `.map-full`) bắt buộc có `position: relative; overflow: hidden` để canvas MapLibre không tràn ra ngoài thẻ.
- **Ranh giới vai trò trên bản đồ:**
  - **Reporter:** chỉ hiển thị vị trí GPS hiện tại của người dùng (màn Gửi phản ánh) hoặc điểm GPS `evidence[0]` + vòng sai số `0–60 m` của chính Reporter (màn Chi tiết / Bản đồ phản ánh). **Tuyệt đối không vẽ tuyến đường dự án.**
  - **Drone Operator:** chỉ hiển thị tuyến bay, các chặng và đoạn thiếu độ phủ (`M19`) được giao + nút dẫn đường Google Maps (`a.secondary-button`); không thêm điểm tiếp cận và không trộn điểm lỗi Reporter.
  - **Crew:** hiển thị tuyến/điểm nhiệm vụ được giao và định vị lỗi của Crew.

### J. Hồ sơ, Form & Nút chuẩn
- **Không hiển thị `Mã người dùng` (UUID)** trong sheet `Sửa hồ sơ` ở tất cả vai trò (Crew, Drone Operator, Reporter).
- Ô nhập nhiều dòng (`textarea`), nút hành động nguy hiểm (`.danger-button`) và liên kết dạng nút phụ (`a.secondary-button`) đã được quy chuẩn sẵn trong `roadguard-390.css`.

---

## 5. Quy tắc chuyển từ Preview sang API thật (Cấm Hard-code trong `app/` & `src/`)

Tất cả yếu tố phục vụ xem trước chỉ được phép tồn tại trong `docs/design/*-390/`. Khi bắt đầu triển khai giao diện thật và nối API trong `app/` và `src/`, **bắt buộc loại bỏ 100%** các thành phần sau:

| Thành phần chỉ dùng ở Preview | Yêu cầu khi triển khai thật trong `app/` & `src/` |
| --- | --- |
| Dòng phụ `"Bản mẫu"`, `"Bản mẫu Drone"`, `"Bản mẫu Reporter"` | Thay bằng ngày/thông tin phiên thực tế hoặc ẩn nếu không có nguồn. |
| Nút lưới mở danh sách màn hình (`#scenarios-btn`) & sheet `Dữ liệu` | Không gắn vào header hay bất kỳ màn nào của app thật. |
| Dropdown mô phỏng GPS (`#gps-sim-select`), nút `Thử lỗi 409/412`, công tắc giả mất mạng | Đọc trực tiếp từ `expo-location`, trạng thái mạng thật và phản hồi HTTP thật từ BE. |
| Dữ liệu mẫu hard-code (`ĐH.05`, `Vĩnh Lộc B`, `Cầu Bà Lát`, `Tân Kiên`, mảng nhiệm vụ/phản ánh giả, tên/email mẫu) | Chỉ render từ phản hồi API đã pin + SQLite durable local state. Khi chưa có dữ liệu thì hiển thị trạng thái rỗng/đang tải/lỗi trung thực. |
| Giả lập tiến độ tải (`setTimeout` 60% → 100%) hoặc giả xác minh | Theo dõi tiến độ upload thật (`M20–M24` / `M18`), chỉ đổi trạng thái sau receipt/readback từ server. |
