# Quy tắc kiểm tra giao diện Mobile

Áp dụng cho thiết kế mới và khi chỉnh màn hiện có của mọi vai trò. Đọc [skill dự án](../skills/roadguard-mobile-ui/SKILL.md) và [DESIGN](../../skills/DESIGN.md). Quyền, dữ liệu và bước duyệt theo từng vai trò.

## Trước khi dựng

- [ ] Ghi vai trò, chế độ làm việc, ID, đường vào/ra và quyền trong [phiếu](../skills/roadguard-mobile-ui/assets/screen.md). Chọn một [ảnh chuẩn](../../docs/design/crew-390/reference/README.md) và nêu khác biệt theo công việc. Ưu tiên chuẩn mới trong DESIGN mục 1A–1C cho màn mới. Không đổi màn cũ ngoài phạm vi.
- [ ] Với mỗi số, nhãn và nút, xác định nguồn hoặc fixture. Đối chiếu [API](../skills/roadguard-mobile-ui/references/api.md), phiên bản, quyền, trạng thái khi thiếu dữ liệu và điều kiện xác nhận. Bỏ số không có nguồn. Không thêm tab, nút lưới demo, công cụ thử hoặc công tắc giao diện ở header.
- [ ] Chọn sheet cho một quyết định ngắn. Chọn trang riêng khi cần nhiều bước, nhập dài, camera hoặc bản đồ chính. Không dùng popup chồng popup.
- [ ] Preview vai trò mới nạp trực tiếp `docs/design/shared-390/roadguard-390.css` và `roadguard-shell.js` (`RG.*`). Menu `Màn hình <Vai trò>` dùng `.pair` (`Dữ liệu` + `Sáng / tối`) và lưới 2 cột `.choices`/`.choice`; nút nhận việc/chuyến mở sheet danh sách chờ nhận xếp theo hạn gần nhất (`.task-choice.first-choice`); `Bộ lọc` dùng `<form id="filter-form">` với `<select>` chuẩn và không lặp 2 nút `Xóa bộ lọc` cùng lúc; `Đồng bộ` và `Hồ sơ` giữ đúng cấu trúc `.sync-overview`/`.policy-preview` và `.profile-hero`/`.profile-info`/`.profile-settings` theo vai trò; không hiển thị `Mã người dùng` (UUID) trong `Sửa hồ sơ`; dùng `RG.stepperHtml` cho timeline trạng thái thật từ BE.
- [ ] Mọi màn có bản đồ đều có nút chuyển **Vệ tinh / Bản đồ** (`.map-layer-toggle`). Bản đồ Reporter chỉ hiển thị vị trí GPS người dùng / điểm phản ánh của mình trên nền đường phố hoặc vệ tinh (tuyệt đối không vẽ tuyến dự án). Bản đồ Drone chỉ hiển thị tuyến/chặng/đoạn thiếu độ phủ được giao + dẫn đường Google Maps.
- [ ] **Cấm hard-code khi nối API thật (`app/` & `src/`):** Mọi dòng `"Bản mẫu…"`, nút lưới chọn màn, dropdown mô phỏng GPS, nút `Thử lỗi 409/412`, công tắc giả mất mạng và fixture tuyến/nhiệm vụ/tài khoản chỉ thuộc `docs/design/*-390/`. Ứng dụng thật phải hiển thị 100% từ API/SQLite/cảm biến thật như người dùng đang sử dụng.

## Khi thử như người dùng

- [ ] Người dùng biết đang thao tác trên đối tượng nào, hạn nào cần ưu tiên và bước kế tiếp. Mã dễ nhận ra, thời gian giao khác hạn hoàn thành. Không dựa riêng vào màu.
- [ ] Đọc được tiếng Việt dài ở 100% và 150%, nút tối thiểu 48 × 48, icon có nhãn, không cắt lý do khóa. Một vùng cuộn chính, không tràn ngang hoặc bị thanh dưới che.
- [ ] Kiểm tra computed style khi chuyển màn, mở sheet và xem bản đồ. Tất cả tiêu đề cùng cấp phải khớp họ chữ, cỡ, độ đậm và chiều cao dòng trong DESIGN. Kiểm tra cả chữ có dấu, placeholder, nhãn nút và số. Chỉ mã nhiệm vụ có ngoại lệ monospace.
- [ ] Thẻ và sheet mở đúng bản ghi theo mã ổn định, kể cả hai dòng trùng tên. Back bảo toàn lựa chọn, bản nháp và vị trí cuộn khi quay lại danh sách. Nêu rõ nếu dữ liệu mẫu mất sau tải lại.
- [ ] Bản đồ có chú giải, vị trí đích, trạng thái khi chưa định vị và cách quay lại. Hướng thẳng và lộ trình đi đường phải được phân biệt. Kiểm tra mất WebGL và GPS riêng.
- [ ] Kiểm tra rỗng, đang tải, lỗi, mất mạng, quyền bị từ chối, thao tác lặp và thử lại khi có liên quan. Không báo thành công khi chỉ mới lưu máy.
- [ ] Playwright thao tác qua giao diện, thử luồng chính và ngoại lệ. Chrome DevTools đối chiếu 390 px sáng/tối, vùng bấm, console, mạng và lỗi hiển thị. Ghi những ca chưa thử. Không dùng dữ liệu thật cho mẫu.
- [ ] Chỉ tích hợp sau khi mẫu được duyệt. Giữ kiểm thử native và API riêng theo scope ứng dụng. Không thêm dependency, API hay quyền ngầm từ mẫu.
- [ ] Nếu bàn giao HTML độc lập, mở chính file ở chế độ mất mạng. Kiểm tra ảnh, bản đồ MapLibre, camera mẫu, Back và yêu cầu mạng ngoài. Không dựa riêng vào bản chạy qua localhost.

## Trước khi bàn giao

- [ ] Chrome 390 × 844. Kiểm bốn tổ hợp sáng/tối × chữ 100/150%. So ảnh chuẩn với header, lề 16, thẻ, nhãn, nút, khoảng cuộn dưới và sheet. Cuộn tới dòng cuối, mở bàn phím hoặc mô phỏng vùng nhìn thu hẹp khi có form. Chụp bằng chứng không có thông tin thật.
- [ ] Thử hai đối tượng trùng tên, nhấn hai lần, đổi phiên khi đang tải, rớt mạng sau POST và tải lại sau xung đột. Ghi riêng ca không áp dụng hoặc chưa chạy. Không hiển thị thành công trước bằng chứng đúng cấp.
- [ ] Quét nhầm vai trò. Reporter bổ sung giữ reportId, Drone giữ legId và clip khác, Crew giữ taskId và assignmentId. Không áp ngưỡng ảnh hay GPS Crew cho Drone và Reporter. Không dùng phản hồi 202 làm căn cứ hoàn tất.
- [ ] Tự rà hai lượt. Lượt một kiểm khả năng tìm và hoàn thành việc. Lượt hai kiểm hợp đồng, quyền, dữ liệu và phục hồi. Nêu file, cách mở, thao tác, kết quả mong đợi, bằng chứng đã chạy và phần chưa kiểm. Không lấy ảnh Chrome thay kết quả Android.
