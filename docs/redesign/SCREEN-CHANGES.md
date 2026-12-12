# Thay đổi màn hình V4

| Nhóm | Màn hình và tác động |
| --- | --- |
| App shell và Auth | Root và layout theo vai trò, Đăng nhập, Đăng ký, OTP, đổi mật khẩu bắt buộc và sheet khôi phục. Header Obsidian dùng chung, biểu mẫu gọn, trạng thái focus/disabled tương phản. Giữ xác thực, ràng buộc phiên và hành động quay lại. |
| Reporter | Home, Report, Capture, Uploads, Track, Report Detail, Supplement, Feedback, Account, Profile. Home và Track có các hàng gọn, form ảnh giữ nhãn và trạng thái tải, trình xem bằng chứng và tài khoản theo Light/Dark. |
| Drone Operator | Home, Requests, Request Detail, Decline, Work Package, Survey Map, Upload, Sync, Log, Profile. Ưu tiên nhiệm vụ thật, ô tìm kiếm/lọc gọn, nhóm trạng thái và dữ liệu kỹ thuật, header nhất quán trên màn sâu. |
| Crew | Home, Tasks, Work Order Detail, Task Map, Navigation, FIELD Review, Field Discovery, Report Defect, Viewfinder, Execution Timeline, Progress, Complete, Repair Correction, Receiving, Notifications, Sync, Sync Details, Profile. Nhóm tác vụ và biểu mẫu dùng palette V4. Route wrapper kế thừa màn con. |
| Dùng chung | Header, dock, SafeAreaScreen, ObjectRow/GroupedObjectList, Button/InputField/Card, chip, status badge, empty state, toast, picker, tiến độ Reporter. |

Ma trận 48 tệp route/entry/layout tại [ma trận màn hình](03-SCREEN-ACTION-MATRIX.csv). Áp dụng V4 cho lớp trình bày, giữ dịch vụ/payload và các quy tắc chặn nghiệp vụ từ các màn hiện có.

Thay đổi điều hướng gồm bỏ entry active dư `/(drone)/request`, tái sử dụng tab Crew/Reporter với router của cây React hiện hành và bỏ bấm lại tab gốc. Operator giữ reset child navigator đúng scope. Tính mã hiển thị từ tập peer IDs một lần mỗi lần render thay cho mỗi hàng. Map dùng WebView source ổn định khi dữ liệu hình học giống nhau, vẫn cập nhật khi route thay đổi hoặc người dùng yêu cầu tải lại.
