# Crew · Duyệt giao diện ở 390 px

Mẫu chạy độc lập, dùng ảnh, giờ giao, vị trí và chính sách giả lập. Tải lại trang sẽ xóa phiên mẫu. Không gọi API, không xin quyền camera hay GPS. Dữ liệu đường là hình học minh họa với MapLibre GL JS 6.11.2.

## Mở và đóng gói

Chạy trong thư mục này. Dùng node_modules sẵn có của Web, gồm MapLibre và esbuild. Chọn tên HTML chưa tồn tại. Không đưa file sinh ra vào Git.

```powershell
$modules = 'D:/Project FE/FE_Drone_Web/node_modules'
node pack.cjs $modules "$env:TEMP/RoadGuard-Crew-Review.html"
python serve.py "$modules/maplibre-gl/dist"
```

Mở file HTML riêng hoặc [localhost](http://127.0.0.1:4390/docs/design/crew-390/). Đặt Chrome 390 × 844. Mỗi lần sửa, thử lại cả file HTML bằng chế độ Offline trong Chrome DevTools. Nếu bản đồ trống, kiểm tra WebGL và worker cục bộ. Tệp đóng gói dùng worker dạng classic để tương thích khi mở qua file.

## Kịch bản thử lại

1. **Nhận việc** — Từ Trang chủ chọn Nhận việc. So FIELD-044 với FIELD-046, xem ngày giao và hạn. Thử mất mạng, nút nhận phải khóa. Khi có mạng lại, FIELD-046 giao lại chỉ có lựa chọn nhận.
2. **Khảo sát** — Chụp ảnh → FIELD-032 → chọn loại, ghi chú, nhập 30 × 25 × 4 cm. Thử GPS ngoài hai đầu tuyến, ảnh chỉ lưu nháp. Chuyển về 60 m và chụp 5 ảnh. Chỉ ảnh 1 chốt GPS. Lưu kết quả và xem cùng lỗi từ Khảo sát và Đồng bộ → Hàng đợi. Mở ảnh thứ 5 rồi quay lại. Thử hai lỗi cùng loại, kiểm tra đúng số thứ tự và ghi chú.
3. **NORMAL** — Chụp ảnh → FIELD-058 → lỗi 2 → chụp 3 ảnh trước → Dùng ảnh → chụp sau. Thử GPS ở 132 m, yếu và mất tín hiệu. Ba ảnh nháp không tính vào hồ sơ. Thử 60, 80 và 120 m, thu được 3 ảnh hợp lệ, hai cảnh báo. Kiểm tra lại vị trí mỗi ảnh sau theo lỗi gốc. Mở rộng bản đồ, kiểm tra hướng thẳng và khoảng cách. Đối chiếu ảnh trước ngay trong camera. Lưu và mở Hàng đợi, lỗi 2 giữ nguyên số khi được xử lý trước lỗi 1.
4. **Fast Track** — Thử một ổ gà mới với số đo trên, chọn checklist và chụp 4 ảnh. Chọn sửa nhanh, dùng lại bộ 4 ảnh làm bộ trước. Sau sửa chụp thêm 3 ảnh, không hỏi GPS lần nữa. Đây là chính sách mẫu.
5. **Camera** — Từ menu chọn Chụp bằng chứng. Chụp 2 ảnh và kiểm tra nút Dùng ảnh còn khóa. Chụp đến 5 ảnh rồi chạm ảnh bên trái, xem ảnh thứ 5 và quay lại. Bỏ dần đến 2 ảnh, nút phải khóa lại. Bỏ ảnh cuối cùng thì kiểm tra mốc GPS được lấy lại ở lần chụp kế tiếp. Không có nút quay lại thứ hai cạnh nút chụp.
6. **Xem ảnh** — Chạm một ảnh trong bộ ảnh, hồ sơ hoặc hàng đợi. Kiểm tra tên lỗi, thời điểm, số thứ tự, phóng to, chuyển ảnh và quay lại đúng nơi. Đối chiếu hai dòng tọa độ mẫu với bản đồ. Lỗi mới lấy vị trí Crew làm vị trí lỗi. Với NORMAL, thử hai ảnh sau ở hai khoảng cách khác nhau. Với Fast Track, ảnh sau chỉ tham chiếu vị trí trước sửa.
7. **Danh sách chọn** — Mở Loại lỗi, Lý do từ chối và hai bộ lọc. Kiểm tra dấu tích, màu, mở lên hoặc xuống, chọn và đóng bằng Escape. Chọn Đã từ chối thì Chế độ phải khóa, đổi lại Đã nhận để mở khóa.
8. **Trình bày** — Dùng menu ô vuông duyệt 18 mục, sáng/tối và cỡ chữ 100%/150%. Kiểm tra vùng chạm, nội dung dài, bản đồ, điều hướng và console. Đối chiếu phông chữ với DESIGN. Ở 100% chỉ có 6 cỡ chữ 12, 13, 14, 16, 20 và 22 px. Kiểm tra tiêu đề trang 22/700 và tiêu đề sheet 20/700. Thực hiện theo [quy tắc UI](../../../.agents/rules/mobile-ui.md).

Mốc nghiệp vụ của mẫu là hồ sơ bàn giao RC3 ngày 14/12/2026, mục GPS trong `03-MOBILE.md` và lỗi `422 normal_photo_outside`. Kiểm chứng lại server và thiết bị trước khi tích hợp thật.
