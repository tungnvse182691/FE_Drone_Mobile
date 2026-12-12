# Quy tắc frontend RoadGuard Hoàng Hải V4

V4 theo phê duyệt của owner ngày 13/12/2026. Giữ nhánh `khoa`, commit theo nhóm thay đổi đạt kiểm chứng và bảo toàn WIP. Nguồn thị giác được khóa trong [hệ thiết kế V4](02-V4-DESIGN-SYSTEM.md).

Thứ tự áp dụng là bất biến nghiệp vụ/an toàn, yêu cầu owner, HTML V4, quy tắc dự án và nguồn thiết kế tham khảo. Với màn thuần thị giác, giữ hàm xử lý và dữ liệu hiện có. Nếu thay đổi workflow hoặc payload, đối chiếu operation liên quan trong source FE và contract đã pin. Môi trường Backend đang triển khai là giá trị cấu hình hiện có của ứng dụng.

[AGENTS.md](../../AGENTS.md) tiếp tục quy định role, phân vùng phiên, quyền, version, idempotency, journal, receipt, trạng thái chưa rõ kết quả, quyền bằng chứng, UD-06 và WGS84. Dùng `skills/roadguard/SKILL.md` cho phần workflow, `skills/DESIGN.md` và skill Khoa cho UI, Expo Design System cho token, Expo Native UI cho hệ điều khiển, UI UX Pro Max cho hierarchy và React Native Skills cho hiệu năng. Các biến thể thiết kế trước V4 thuộc lịch sử.

Mở [ma trận màn hình](03-SCREEN-ACTION-MATRIX.csv), [quy tắc component](04-COMPONENT-AND-UX-RULES.md), [hiệu năng](05-FRONTEND-PERFORMANCE.md), [QA](06-QA-PROTOCOL.md) và [checkpoint](checkpoint.json) khi nhận tác vụ.
