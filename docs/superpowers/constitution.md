# Nguyên tắc phát triển giao diện RoadGuard Mobile

Ngày 14/12/2026 · Điểm bắt đầu trên nhánh `main` tại `5c8bcbe` · Đợt đầu gồm [Trang chủ Crew](../../app/%28crew%29/home.tsx) và [Công việc](../../app/%28crew%29/tasks.tsx).

## 1. Phạm vi quyết định

Tài liệu này ghi nguyên tắc của đợt giao diện Mobile theo yêu cầu của trưởng nhóm ngày 14/12/2026. Áp dụng cùng [quy tắc repo](../../AGENTS.md), [thứ tự nguồn](../specs/00_Governance/01_Authority-and-Source-of-Truth.md) và [hướng dẫn giao diện](../../skills/DESIGN.md). Quyết định dùng màu Web Hoàng Hải có ưu tiên trong phạm vi màn được duyệt. Quy trình [RoadGuard Mobile UI](../../.agents/skills/roadguard-mobile-ui/SKILL.md) và [checklist](../../.agents/rules/mobile-ui.md) áp dụng cho thiết kế mới ở tất cả vai trò. Giữ token ứng dụng hiện hữu cho đến khi duyệt từng phạm vi.

| Bước | Điều kiện chuyển bước |
| --- | --- |
| Constitution | Ghi rõ phạm vi, giới hạn, nguồn dữ liệu và cách kiểm chứng. |
| Specify | Mô tả việc Crew cần làm, dữ liệu cần đọc và các trạng thái phải thấy trên hai màn. |
| Clarify | Chốt bố cục, cách hiểu lịch và tiến độ. Nêu riêng nội dung còn thiếu nguồn. Duyệt đặc tả trước khi lập kế hoạch. |
| Plan | Xác định thành phần tái sử dụng, tệp tác động, ranh giới Web và native, cách kiểm tra và hoàn tác. |
| Tasks | Chia việc theo kết quả quan sát được, nêu phụ thuộc và phép kiểm tra cho từng việc. |
| Analyze | Đối chiếu yêu cầu với mã FE, BE tại phiên bản đã xác định, quyền, hợp đồng và kiểm thử hiện hành. Xử lý mâu thuẫn trước khi sửa phần liên quan. |
| Implement | Làm từng nhóm đã duyệt, kiểm thử, tự rà soát, lưu mốc cục bộ. Chỉ đẩy lên remote khi có yêu cầu. |

### Mốc duyệt và phạm vi tiếp theo

Mốc đổi model của Task 1 đã qua. Trưởng nhóm duyệt hướng thiết kế Crew tại `1b35a5a` ngày 14/12/2026. Các màn Mobile mới dùng [ảnh chuẩn](../design/crew-390/reference/README.md), [cách dựng](../../skills/DESIGN.md) và [phiếu theo vai trò](../../.agents/skills/roadguard-mobile-ui/assets/screen.md). Dùng [UI/UX Pro Max](../../.agents/skills/ui-ux-pro-max/SKILL.md) và Superpowers. [Kế hoạch ban đầu](plans/2026-12-14-crew-home-tasks.md) lưu thứ tự của đợt Crew. Chỉ dừng duyệt phần thiết kế mới, không lặp bước đổi model. Nghiệm thu mẫu tách riêng với việc giao tích hợp, kiểm API và thử thiết bị.

## 2. Bảo toàn hành trình và dữ liệu

- Giữ Expo Router, Stack gốc, kiểm tra phiên và vai trò, điều hướng đầy đủ nhóm, Zustand và TanStack Query. Quyền xem, nhận, chụp và gửi hồ sơ vẫn theo luồng thật. Không tự cấp phiên Crew để xem trên trình duyệt.
- Bảo toàn lối vào chọn nhiệm vụ để chụp, nhận việc cần xác nhận, xem tất cả và mở chi tiết. Giữ tìm kiếm, bộ lọc, nhóm trạng thái, phân trang, tải lại và phục hồi dữ liệu. Kiểm [ma trận màn hình Crew](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md) cùng mã hiện hành.
- Tái sử dụng dữ liệu truy vấn theo đúng phiên, người dùng và bộ lọc. Không gọi thêm API để trang trí. Giữ mã hiển thị, vị trí, loại công việc, trạng thái, hạn và lý do chưa thao tác được.
- Phân biệt hạn nhiệm vụ với lịch hẹn. Ngày theo giờ Việt Nam. Việc quá hạn và việc chưa có hạn luôn có đường truy cập. Không tự gán ngày cho dữ liệu thiếu.
- Số việc đã tải không đại diện cho tổng của máy chủ. Chỉ tính tỷ lệ từ cùng một tập có tử và mẫu xác định. Khi thiếu mẫu số hoặc chưa tải, dùng nhãn trạng thái phù hợp. Tách hoàn thành nhiệm vụ, tải tệp, xác minh tệp và duyệt hồ sơ.
- Không tạo dữ liệu sản xuất giả, không tự đổi ngưỡng nghiệp vụ, quyền, API, mã lỗi, nhật ký ngoại tuyến, khóa ký hay cơ chế gửi lại. Không ghi thông tin đăng nhập, tọa độ thật, đường dẫn ký hoặc dữ liệu riêng của Crew vào ảnh kiểm thử.

## 3. Ngôn ngữ hình ảnh

- Nguồn nhận diện là SKILL.md Hoàng Hải do trưởng nhóm gửi và bộ màu Web đối chiếu tại `D:\Project FE\FE_Drone_Web\src\components\arc\foundation.css`. Dùng [design-tokens.ts](../../src/design-tokens.ts) làm đầu mối cho Mobile. Ánh xạ theo vai trò màu, không rải mã màu trong màn hình.
- Nền sáng Mineral Stone `#efece6`, nền tối Obsidian `#0e0c0d`, điểm nhấn Solar Orange `#f97316`. Dùng màu chữ, nút và trạng thái đúng từng nền. Màu cam dành cho hành động chính hoặc lựa chọn hiện hành. Kiểm độ tương phản ở cả hai chế độ.
- Tham khảo Minimal Studio cho phân cấp, khoảng cách và nhóm điều khiển. Tham khảo Optical Frost cho điểm nhấn ngày và lớp nổi. Giữ icon MaterialIcons có nhãn, tránh lớp kính làm mờ chữ, emoji và thẻ lồng nhau. Không nhập màu, nội dung mẫu hay tài nguyên quảng cáo của hai prompt.
- Mẫu mới ưu tiên phông hệ thống theo DESIGN, SF Pro cho chữ và SF Mono cho mã khi có. Nếu thiếu, ghi rõ phông thay thế và kiểm tra dấu tiếng Việt. Không tự thêm phụ thuộc hoặc tải phông ngoài.
- Một vùng cuộn dọc chính. Vùng chạm ít nhất 48 × 48, ô nhập từ 16, tôn trọng cỡ chữ hệ thống, bàn phím và vùng an toàn. Riêng Crew giữ đủ bốn đích Trang chủ, Công việc, Đồng bộ, Hồ sơ. Vai trò khác dùng các đích đã xác nhận của vai trò đó. Đảm bảo nội dung cuối cuộn được qua thanh dưới.

## 4. Chrome và thiết bị

- Đợt này chỉ xem Mobile trên Chrome, không chạy máy ảo. Giữ ứng dụng Expo hiện tại. Khi có import không tương thích, cô lập ở ranh giới nhỏ nhất bằng biến thể `.web.tsx` và `.native.tsx` hoặc bản mặc định tương thích. Nhánh Platform.OS chỉ dùng khi import đã an toàn.
- Kiểm tra đường dẫn import qua layout, phiên, SQLite, bộ chọn ngày, bản đồ, camera và mã ký. Không thay kho khóa bằng lưu trữ trình duyệt, không giả xác nhận máy chủ. Nếu thiếu phần cứng, giải thích giới hạn ngay tại thao tác liên quan.
- Khi cần minh họa tình huống thiếu dữ liệu thật, chỉ dùng bộ kiểm thử tách biệt có nhãn, không kết nối luồng ghi thật. Báo riêng kết quả giao diện, HTTP, thiết bị và đồng bộ ngoại tuyến.

## 5. Tiêu chí kiểm chứng

| Hạng mục | Bằng chứng cần có khi triển khai |
| --- | --- |
| Phạm vi | Ghi nhánh, SHA, tệp thay đổi, tình trạng công việc có sẵn. Không sửa BE trong đợt giao diện. |
| Chrome | Chỉ thử chiều rộng 390 CSS px, sáng và tối. Dùng Playwright cho thao tác và Chrome DevTools cho bố cục, console, mạng. Kiểm tràn ngang, chồng chữ, nút bị che, cuộn lồng, tải lại trang và lỗi console. |
| Luồng | Kiểm đang tải, rỗng, lỗi, lỗi một phần, có dữ liệu, tải thêm, bộ lọc, trở về từ chi tiết, truy cập sai vai trò. Không báo rỗng khi truy vấn lỗi. |
| Kỹ thuật | Đo dung lượng ổ trước khi build. Chạy typecheck, test liên quan, kiểm tra hồi quy theo phạm vi, kiểm bundle Expo Web và diff. Ghi lệnh, kết quả và phần chưa chạy. |
| Giới hạn | Chrome không chứng minh camera, GPS, bảo mật thiết bị hay đồng bộ native. Không đánh dấu nghiệm thu Android từ ảnh web. |
