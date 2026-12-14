---
name: roadguard-mobile-ui
description: Use when designing, revising, implementing or reviewing any RoadGuard Mobile screen, dialog, navigation, map or field evidence flow for Crew, Reporter, Drone Operator or Auth, including Chrome previews.
---

# RoadGuard Mobile UI

Đọc [AGENTS](../../../AGENTS.md), [quy tắc UI](../../rules/mobile-ui.md), [DESIGN](../../../skills/DESIGN.md) và [constitution](../../../docs/superpowers/constitution.md). Luôn dùng Superpowers và [UI/UX Pro Max](../ui-ux-pro-max/SKILL.md). Khi chạm dữ liệu hoặc quyền, đọc [nghiệp vụ](../../../skills/roadguard/SKILL.md) và đối chiếu mã nguồn cùng hợp đồng đã chọn.

## Một vòng làm việc

1. **Constitution** — Ghi vai trò, phạm vi mẫu hay ứng dụng, nguồn quyết định, phiên bản và giới hạn thiết bị. Kiểm tra thay đổi đang có. Đừng thay màu toàn app khi chỉ sửa một màn.
2. **Specify** — Viết một tình huống ở ngôi người dùng. Liệt kê điểm vào, thông tin để quyết định, thao tác chính, kết quả và đường quay về. Gắn mỗi trường với nguồn, đơn vị và trạng thái thiếu dữ liệu.
3. **Clarify** — Đối chiếu quyết định mới nhất với FE và BE. Cô lập điểm chưa xác nhận. Chỉ hỏi khi khác biệt làm thay đổi quyền, dữ liệu hoặc hành vi quan trọng. Giữ quyết định đã chốt.
4. **Plan** — Tái dùng token, hàng, thẻ, nút, thanh dưới và bản đồ hiện có. Chọn sheet cho xem nhanh hoặc một quyết định, trang riêng cho nhập dài, camera hoặc bản đồ chính. Vẽ cả nhánh quay lại, mất mạng, lỗi và tiếp tục.
5. **Tasks** — Làm mẫu tương tác độc lập trước cho thiết kế mới. Đặt dữ liệu mẫu sát thực tế, có mã dài, việc cũ, không hạn, rỗng, lỗi, mất mạng. Chọn mẫu phù hợp với vai trò. Giữ kết nối và tài khoản thật ngoài preview.
6. **Analyze** — Thử như người dùng trên Chrome 390 px. So từng trạng thái với [checklist](../../rules/mobile-ui.md), chụp trước và sau trong thư mục tạm. Sửa và chạy lại ca lỗi. Mời chủ dự án thử mẫu trước khi tích hợp.
7. **Implement** — Sau khi được duyệt, triển khai đúng scope, tách phần web và native khi cần. Kiểm lại quyền, nguồn dữ liệu, Back, đồng bộ và accessibility. Phân biệt kết quả mock, API, thiết bị thật.

## Tình huống tự kiểm

- Crew chọn việc, phân biệt giờ giao và hạn, mở đúng lỗi cùng loại, xem từng ảnh rồi quay về đúng danh sách. Thử GPS yếu, 60/80/120/132 m, ảnh thứ năm, Fast Track và NORMAL. Xem [mẫu](../../../docs/design/crew-390/index.html) và [logic mẫu](../../../docs/design/crew-390/field.js).
- Drone Operator thấy nhiệm vụ bay, chặng, tiến độ từng clip và cách thử lại đúng clip. Không áp giới hạn ảnh hoặc GPS hoàn công của Crew cho video.
- Reporter theo dõi báo cáo, biết lý do cần bổ sung và mở đúng báo cáo. Auth hiển thị lỗi và thao tác khôi phục, không tạo thanh việc của Crew.

Bàn giao đường dẫn thử, thao tác ngắn nhất, bằng chứng đã kiểm, vấn đề còn mở và phần chưa chạy. Không coi màn xem trước là bằng chứng triển khai backend.
