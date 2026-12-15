---
name: roadguard-mobile-ui
description: Use when designing, previewing, reviewing or implementing RoadGuard Mobile screens, sheets, navigation, maps, capture, uploads or screen-to-API integration for Crew, Reporter, Drone Operator, Profile or Auth. Excludes backend-only work and the PM or Supervisor web console.
---

# RoadGuard Mobile UI

Mẫu chuẩn là Crew `1b35a5a`. Kế thừa cách trình bày, tra quyền và hành động riêng theo vai trò.

1. **Constitution.** Đọc [AGENTS](../../../AGENTS.md), [constitution](../../../docs/superpowers/constitution.md) và [rule](../../rules/mobile-ui.md). Dùng Superpowers và [UI/UX Pro Max](../ui-ux-pro-max/SKILL.md). Chọn phạm vi preview, tích hợp hoặc review. Không tự chuyển chế độ.
2. **Specify.** Điền [phiếu một màn và prompt mẫu](assets/screen.md) trong kế hoạch. Ghi ai đang làm gì, ID nào, điều gì giúp họ quyết định, một hành động chính và kết quả sau Back.
3. **Clarify.** Khi có dữ liệu hoặc quyền, đọc [hướng dẫn API theo vai trò](references/api.md) và [nghiệp vụ](../../../skills/roadguard/SKILL.md). Phân biệt mẫu, hợp đồng đích, BE đã kiểm và HTTP đã chạy. Nếu thiếu căn cứ, khóa riêng bước phụ thuộc, không bịa dữ liệu thật.
4. **Plan.** Mở [ảnh chuẩn](../../../docs/design/crew-390/reference/README.md) gần nhất, [DESIGN mục 1A–1C](../../../skills/DESIGN.md) và [bộ layout dùng chung 390 px](../../../docs/design/shared-390/LAYOUT-GUIDE.md). Mọi bản preview vai trò mới **bắt buộc** khởi tạo từ [template.html](../../../docs/design/shared-390/template.html), nạp trực tiếp [roadguard-390.css](../../../docs/design/shared-390/roadguard-390.css) và dùng helper [roadguard-shell.js](../../../docs/design/shared-390/roadguard-shell.js) (`RG.*`) cho menu màn hình, sheet Dữ liệu, Bộ lọc `<select>`, Nhận việc/chuyến, Đồng bộ, Hồ sơ (không hiển thị `Mã người dùng` UUID) và timeline `RG.stepperHtml`. Mọi màn có bản đồ đều có chuyển chế độ **Vệ tinh / Bản đồ** (`.map-layer-toggle`); bản đồ Reporter chỉ hiện vị trí GPS người dùng / phản ánh của mình (không vẽ tuyến dự án). Không tự viết class CSS trùng lặp (`.chip`, `.primary-cta`, `.select-option`, `.notice-box`). Thay chỉ số, nội dung, nút và tab theo vai trò. Xem nhanh dùng sheet, nhập dài, camera và bản đồ chính dùng trang riêng.
5. **Tasks.** Với màn mới, tạo [preview tương tác](../../../docs/design/crew-390/README.md) độc lập bằng fixture. Gồm một ca chính, một ca không đủ quyền, một ca mất mạng và dữ liệu dài. Với mẫu đã duyệt và được giao tích hợp, giữ bố cục và viết test adapter trước.
6. **Analyze.** Thử bằng thao tác thật trên Chrome 390 px theo [checklist](../../rules/mobile-ui.md). So ảnh, sửa và chạy lại ca lỗi. Chờ duyệt màn mới trước khi gắn thật. Không hỏi lại thiết kế chung đã chốt.
7. **Implement.** Chỉ khi được giao, nối adapter → query hoặc mutation → trạng thái hiển thị. **Tuyệt đối không mang bất kỳ dữ liệu hard-code, nhãn `"Bản mẫu"`, nút chọn màn, mô phỏng GPS/lỗi hay fixture preview nào vào `app/` và `src/`** — ứng dụng thật phải hiển thị hoàn toàn như người dùng đang vận hành từ API/SQLite/cảm biến thật (xem mục 5 trong `LAYOUT-GUIDE.md`). Kiểm guard, journal, lỗi, đọc lại, Back và quyền sau đổi phiên. Theo [gate](../../../skills/code-review/SKILL.md). Bàn giao đường dẫn, cách thử, ảnh, kết quả và giới hạn riêng cho mock, HTTP và thiết bị.

**Ca phân biệt bắt buộc.** Reporter bổ sung cùng báo cáo dùng M14. Drone thay đúng chặng dùng M18 và đọc M19. Crew đã nhận nhưng thiếu gói thì thử lại M05. Timeout sau POST giữ `UNKNOWN_OUTCOME`. Các mã này thuộc gói B3/B4 ngày 14/12/2026, luôn kiểm lại gói hiện hành.
