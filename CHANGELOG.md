# RoadGuard Mobile changelog

## 2026-12-07

- Hồ sơ đã gửi của Crew phân nhóm số đo, vị trí và ảnh theo lần nộp. Trạng thái sửa chữa hiển thị cùng thông tin nhiệm vụ.

- Cảnh báo ngoại tuyến của Crew dùng chung một kiểu hiển thị. Tiêu đề nêu rõ việc đang bị chặn, nội dung cho biết bước tiếp theo và chi tiết có thể mở khi cần.

- Crew có thể lưu nháp ghi nhận hư hỏng mới trong nhiệm vụ đang thực hiện. Khi có mạng, app tải ảnh, kiểm xác minh và gửi hồ sơ để PM xem xét hoặc để máy chủ đánh giá theo quyền sửa nhanh được cấp.

- Crew có mục Khai báo muộn riêng cho Sửa chữa nhanh. Hồ sơ dùng bản ký bắt đầu đã lưu, hỗ trợ gửi bổ sung và đối soát lệnh sau khi mất phản hồi. Kết quả ngoại lệ không xác minh thời gian gốc, cấp quyền hồi tố hoặc đóng hạng mục sửa chữa.
- Crew xem riêng điểm hư hỏng và GPS tham khảo từ ảnh Reporter, Drone hoặc quan sát hiện trường. Bạn chọn và xác nhận điểm trước khi mở Google Maps. App vẫn mở được nhiệm vụ với API cũ. Đã kiểm trên Pixel với một điểm GPS từ ảnh Reporter trả về qua API-080 trên Ubuntu.
- Crew đọc trạng thái đồng bộ, đối soát thời gian FastTrack V1/V2, kết quả PM và xác nhận đóng theo API-080. Hỗ trợ kết hợp START/FINISH online và ký ngoại tuyến khi nguồn đã được xác nhận. Giữ thông báo giờ thi công chưa xác minh theo dữ liệu máy chủ.

## 2026-11-30

- Kiểm chứng Android: Reporter recovery A/B/C/D và GPS theo file, ba bước signed Offline NORMAL REPAIR với durable receipt, Operator command recovery sau restart và nộp lại đúng nháp video 7792. Coverage khảo sát, AFTER chờ tải và hardware security được ghi riêng, không coi là đã nghiệm thu. [Evidence và giới hạn](docs/worklogs/ANTI-RETEST-OPERATOR-UI-20261130.md)
- Operator: tăng tương phản chữ trên nút gửi dữ liệu, giữ biểu tượng hệ thống dễ đọc trong trình xem video và đưa ô lý do từ chối cùng nút xác nhận lên trên bàn phím.
- Operator giữ nhãn trạng thái từ máy chủ, bỏ nhãn “Nhiệm vụ hiện tại” suy diễn từ trạng thái đã nhận/đang làm trên Trang chủ và danh sách.
- Reporter hiển thị trạng thái đang đăng xuất khi chuyển về đăng nhập, tránh lóe màn Khách hoặc hồ sơ cũ. Phiên vẫn được xóa ngay; bản nháp và dữ liệu chờ gửi được giữ nguyên.

## 2026-11-28

- Hồ sơ Crew khai GPS theo từng ảnh khi dữ liệu có sẵn. Các lệnh đã lưu giữ nguyên nội dung và chữ ký khi gửi lại.
- Hồ sơ đã gửi hiển thị ảnh, GPS, vị trí và lý trình của đúng lần gửi. Có thể mở lần gửi trước từ hồ sơ bổ sung.
- Gỡ màn Bàn giao hồ sơ 42A và các thao tác tạo, gửi, nhập gói khỏi Mobile. Màn Đồng bộ tiếp tục hiển thị lịch sử cần đối soát. Các hồ sơ đã nhận vẫn có bộ đọc ảnh tương thích theo quyền cấp và thiết bị gốc.
- Luân chuyển Crew theo mục 3 của tài liệu BE ngày 28/11/2026. Crew mới thao tác trên lượt giao hiện hành. Quyền với lượt giao cũ do máy chủ xác nhận.
- Giữ Receiving H01, hồ sơ bàn giao tuyến Fast Track và luồng Offline FIELD/REPAIR. [Phạm vi Crew Offline](docs/specs/06_Mobile-Expo/Crew/04_Offline-Signed-Sync-and-Handover.md)
