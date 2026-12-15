# Crew · Duyệt giao diện ở 390 px

Mẫu chạy độc lập, dùng ảnh, giờ giao, vị trí và chính sách giả lập. Tải lại trang sẽ xóa phiên mẫu. Không gọi API, không xin quyền camera hay GPS. Dữ liệu đường là hình học minh họa với MapLibre GL JS 6.11.2.

Xem [đối chiếu 17 thao tác Crew với gói BE](CREW-API.md) để phân biệt hành vi mô phỏng và phần phải nối khi tích hợp.

## Mở và đóng gói

Chạy trong thư mục này. Dùng node_modules sẵn có của Web, gồm MapLibre và esbuild. Chọn tên HTML chưa tồn tại. Không đưa file sinh ra vào Git.

```powershell
$modules = 'D:/Project FE/FE_Drone_Web/node_modules'
node pack.cjs $modules "$env:TEMP/RoadGuard-Crew-Review.html"
python serve.py "$modules/maplibre-gl/dist"
```

Mở file HTML riêng hoặc [localhost](http://127.0.0.1:4390/docs/design/crew-390/). Đặt Chrome 390 × 844. Mỗi lần sửa, thử lại cả file HTML bằng chế độ Offline trong Chrome DevTools. Nếu bản đồ trống, kiểm tra WebGL và worker cục bộ. Tệp đóng gói dùng worker dạng classic để tương thích khi mở qua file.

## Kiểm tra nhanh các luồng bổ sung

- **Trang chủ và Công việc** — Chọn ngày có chấm, ngày trống, Quá hạn và Chưa có hạn. Mở Công việc, tìm `tuyen n3` hoặc mã 041. So sánh với danh sách chưa tải đủ qua nút ô vuông → Dữ liệu.
- **Chuẩn bị ngoại tuyến** — Nhận FIELD-044 hoặc 046, thử mất mạng, đóng bảng rồi vào Công việc → Tiếp tục tải dữ liệu. Không được chụp khi chưa chuẩn bị xong. Bật mạng mô phỏng, tải dữ liệu, xem thông tin công việc. Mở ảnh PM ở FIELD-046 và kiểm tra bộ ảnh chụp vẫn trống.
- **Xác minh** — Tìm 045, chọn Xác minh điểm 01. Thử từng kết luận. Với Có hư hỏng có thể đo để xét sửa nhanh. Thử ghi nhận lỗi khác rồi quay về đúng điểm. Chụp ba ảnh khi không có hư hỏng, ghi chú và lưu. Hàng đợi hiển thị điểm xác minh, không phát sinh lỗi mới.
- **Gói sửa và biên nhận** — Mở một lỗi của FIELD-058, xem Phương án được giao. Chốt một dòng, vào Đồng bộ → Hàng đợi → Thử đồng bộ. Thử lỗi một dòng, mất phản hồi và tra tiến độ. Thử kết thúc khảo sát không phát hiện lỗi. Mô phỏng không thay đổi hàng đợi gốc.

## Kịch bản thử lại

1. **Nhận việc** — Từ Trang chủ chọn Nhận việc. So FIELD-044 với FIELD-046, xem ngày giao và hạn. Thử mất mạng, nút nhận phải khóa. Khi có mạng lại, FIELD-046 giao lại chỉ có lựa chọn nhận.
2. **Khảo sát** — Chụp ảnh → FIELD-032 → chọn loại, ghi chú, nhập 30 × 25 × 4 cm. Thử GPS ngoài hai đầu tuyến, ảnh chỉ lưu nháp. Chuyển về 60 m và chụp 5 ảnh. Ảnh 1 làm mốc lỗi. Kiểm tra GPS của từng ảnh. FIELD-032 đã trễ hạn, chỉ lưu kết quả, không mở sửa nhanh. Lưu kết quả và xem cùng lỗi từ Khảo sát và Đồng bộ → Hàng đợi. Mở ảnh thứ 5 rồi quay lại. Thử hai lỗi cùng loại, kiểm tra đúng số thứ tự và ghi chú.
3. **NORMAL** — Chụp ảnh → FIELD-058 → lỗi 2 → chụp 3 ảnh trước → Dùng ảnh → chụp sau. Thử GPS ở 132 m, yếu và mất tín hiệu. Ba ảnh nháp không tính vào hồ sơ. Thử 60, 80 và 120 m, thu được 3 ảnh hợp lệ, hai cảnh báo. Kiểm tra lại vị trí mỗi ảnh sau theo lỗi gốc. Mở rộng bản đồ, kiểm tra hướng thẳng và khoảng cách. Đối chiếu ảnh trước ngay trong camera. Lưu và mở Hàng đợi, lỗi 2 giữ nguyên số khi được xử lý trước lỗi 1.
   - **Tiến độ sửa chữa** — Đối chiếu các số trên tuyến với từng dòng. Ghi lỗi 2 trước, mở lại hồ sơ từ dòng đã ghi. Chụp dở ảnh sau lỗi 3 rồi quay lại. Nút Tiếp tục phải mở lỗi 3, vẫn chọn được lỗi 1. Chỉ khi đủ ba lỗi đã xác nhận mới được đưa gói vào hàng đợi. Thử thêm FIELD-038 để xem lý do sửa lại.
4. **Fast Track** — Mở Lỗi mới, chọn ổ gà. Thử để trống và vượt từng giới hạn. Điều kiện thi công phải khóa và nêu lý do. Với 50 × 30 × 4 cm, thể tích đúng 0,006 m³, được đánh dấu 5 điều kiện. Đổi sâu thành 4,1 cm, dấu phải mất và không tự khôi phục khi nhập lại 4 cm. Với nứt dọc và ngang, thử độ mở 2,99 mm và 3 mm, chỉ trường hợp đầu được đánh dấu 6 điều kiện.
   - Thử 30 × 25 × 4 cm, đánh dấu đủ điều kiện. Chụp 2 ảnh rồi quay lại, chưa thể sửa nhanh. Chụp đủ 3–5 ảnh trước sửa, giữ nguyên bộ vừa đo. Mỗi ảnh trước cần GPS với sai số tối đa 60 m, ảnh đầu làm mốc. Sau sửa, 2 ảnh chưa cho hoàn thành, từ 3 ảnh mới được xác nhận. Mở hồ sơ kiểm tra hai bộ riêng. Ảnh sau Fast Track không có GPS mới.
   - Ở 5/5, không cho thêm ảnh thứ 6. Chọn một ảnh trong bộ rồi chụp lại. Nếu GPS yếu thì giữ ảnh cũ. Thay hợp lệ, số ảnh vẫn là 5. Mốc bắt đầu lấy giờ muộn nhất của bộ trước, kết thúc lấy giờ muộn nhất của bộ sau. Thử mất mạng và kiểm tra lại hai giờ trong hồ sơ.
5. **Camera** — Từ menu chọn Chụp bằng chứng. Chụp 2 ảnh và kiểm tra nút Dùng ảnh còn khóa. Chụp đến 5 ảnh rồi chạm ảnh bên trái, xem ảnh thứ 5 và quay lại. Bỏ dần đến 2 ảnh, nút phải khóa lại. Bỏ ảnh cuối cùng thì kiểm tra mốc GPS được lấy lại ở lần chụp kế tiếp. Không có nút quay lại thứ hai cạnh nút chụp.
6. **Xem ảnh** — Chạm một ảnh trong bộ ảnh, hồ sơ hoặc hàng đợi. Kiểm tra tên lỗi, thời điểm, số thứ tự, phóng to, chuyển ảnh và quay lại đúng nơi. Đối chiếu hai dòng tọa độ mẫu với bản đồ. Lỗi mới lấy vị trí Crew làm vị trí lỗi. Với NORMAL, thử hai ảnh sau ở hai khoảng cách khác nhau. Với Fast Track, ảnh sau chỉ tham chiếu vị trí trước sửa.
7. **Danh sách chọn** — Mở Loại lỗi, Lý do từ chối và hai bộ lọc. Kiểm tra dấu tích, màu, mở lên hoặc xuống, chọn và đóng bằng Escape. Chọn Đã từ chối thì Chế độ phải khóa, đổi lại Đã nhận để mở khóa.
8. **Đồng bộ và chính sách** — Với FIELD-058, lưu một lỗi và chụp dở lỗi tiếp theo. Kiểm tra số hồ sơ, ảnh chờ gửi và việc đang làm. Thử mất mạng, giả lập lỗi đồng bộ, mở lại ảnh trong hàng đợi. Chọn Ổ gà, Vết nứt và Lỗi khác, đổi sang FIELD-032 để xem cảnh báo trễ hạn. Khi mở chính sách từ màn hình đo, kiểm tra đúng nhiệm vụ và giữ nguyên số đo cùng các mục đã đánh dấu khi đóng.
9. **Hồ sơ** — Kiểm tra header đã bỏ nút sáng/tối và công tắc trong Hồ sơ còn hoạt động. Chạm từng số Chờ nhận, Cần làm và Hoàn thành, mở một nhiệm vụ rồi chọn Về danh sách. Cần làm gồm đã nhận, đang làm và cần sửa lại, ưu tiên hạn gần nhất. Khi chưa tải đủ, hiển thị gạch ngang. Kiểm tra chạm Điện thoại mở đúng ô nhập. Mở Sửa hồ sơ, thử tên trống, số không hợp lệ, đổi tên, số điện thoại và kiểm tra lời chào. Khi ngoại tuyến chỉ xem thông tin. Chạm ảnh đại diện, chọn JPG, PNG hoặc WebP, kéo, phóng to, xoay, hủy, đổi và gỡ ảnh. Mở lại để căn từ ảnh gốc. Sau khi tải lại trang, chỉ thiết lập giao diện được giữ.
10. **Trình bày** — Dùng menu ô vuông duyệt 18 mục, sáng/tối và cỡ chữ 100%/150%. Kiểm tra vùng chạm, nội dung dài, bản đồ, điều hướng và console. Đối chiếu phông chữ với DESIGN. Ở 100% chỉ có 6 cỡ chữ 12, 13, 14, 16, 20 và 22 px. Kiểm tra tiêu đề trang 22/700 và tiêu đề sheet 20/700. Thực hiện theo [quy tắc UI](../../../.agents/rules/mobile-ui.md).

Hồ sơ đối chiếu BE `origin/develop@355e70da`. Xem tài khoản bằng `GET /api/v1/profile`, sửa tên bằng `PATCH /api/v1/me`, đọc và sửa số bằng `GET/PATCH /api/v1/me/phone-number`. Giữ nguyên email, vai trò và tên đăng nhập. Khi tích hợp, hai thao tác sửa có phiên bản và khóa chống gửi trùng riêng. Đọc lại dữ liệu mới nhất sau mỗi lần ghi, xử lý xung đột trước khi ghi tiếp. Ảnh đại diện chỉ ở bộ nhớ của trang. Chưa có trường hay API ảnh đại diện trong hợp đồng hồ sơ này.

Mẫu Crew tham chiếu gói RoadGuard-B3-B4-20261214/MOBILE, gồm MOBILE.md, ui-flow.yaml và ví dụ M05/M07 trong openapi.yaml. Ngưỡng minh họa theo phiên bản mẫu M05, nhập cm cho ổ gà rồi đổi sang mm nguyên, tự tính m³. Trong dữ liệu mẫu, bảo hành đoạn và chính sách có hiệu lực suốt hạn nhiệm vụ. Chưa mô phỏng lưu qua lần tải lại, chữ ký v3, kiểm tra trùng byte, đồng bộ thật hay nghiệm thu B5. Kiểm chứng lại server và thiết bị trước khi tích hợp thật.
