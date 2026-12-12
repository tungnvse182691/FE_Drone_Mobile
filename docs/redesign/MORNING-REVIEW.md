# Kiểm tra RoadGuard V4 trên điện thoại

Tại `F:\Fake_admin\Downloads\mobile\FE_Drone_Mobile` trên nhánh `khoa`, dùng Developer Client RoadGuard đã cài và tương thích với Expo SDK 58, package `com.hoanghai.roadguard` cùng các native module của dự án. Điện thoại cần truy cập Metro qua LAN và dùng cấu hình backend triển khai đang có.

```powershell
Set-Location -LiteralPath 'F:\Fake_admin\Downloads\mobile\FE_Drone_Mobile'
npm start -- --dev-client --lan
```

Mở RoadGuard Dev Client và kết nối tới Metro. App có native module offline và SQLCipher. Cần Developer Client tương thích để thử các hành trình này.

Workspace kiểm thử không có dotenv hay biến cấu hình API đã nạp. Với điện thoại, nạp cấu hình đã được cấp cho Backend triển khai vào phiên PowerShell chạy Metro theo cơ chế hiện có (`EXPO_PUBLIC_API_BASE_URL` hoặc host/cổng phù hợp). Địa chỉ dùng trong runtime được giữ trong cấu hình triển khai. Mức hỗ trợ đồng bộ chế độ hệ thống trên Android phụ thuộc Dev Client, cần xác minh trên máy thật.

1. Kiểm độ sáng/tối theo cài đặt máy, độ tương phản của header, dock, input/error và nút disabled. Thử font scale lớn nhất thường dùng, đặc biệt ở màn hẹp.
2. Auth. Thử Back, bàn phím, hiện/ẩn mật khẩu, recovery, OTP và phiên hết hạn bằng tài khoản được phép. Ghi màn, trạng thái và độ rộng.
3. Reporter. Kiểm bấm tab nhiều lần có giữ nháp, chụp và quay lại, quy định ảnh, tiến độ xác minh và lỗi retry. Giữ nguyên quyền bằng chứng.
4. Operator. Kiểm tìm/lọc rồi xem chi tiết và quay lại, video orientation, hồ sơ đã lưu và trạng thái readback. Đo số lần map tải lại khi chỉ đổi UI.
5. Crew. Kiểm route map/camera, FIELD và nhánh được cấp quyền, nháp an toàn, trạng thái sync/receipt, Back và mất mạng. Ghi bằng chứng bằng tài khoản/fixture được owner cho phép.

So kết quả với [thay đổi đã thực hiện](SCREEN-CHANGES.md) và [test Terminal](TEST-RESULTS.md). Khi báo lỗi, gửi route, chế độ sáng/tối, phiên bản Android, bước tái hiện và ảnh đã loại thông tin riêng tư.


## Git và phạm vi nghiệm thu

Mã V4 ở `0893de00b4ad96a678fc555569f31efd86a55b23` trên nhánh `khoa`. Bundle trên là JS export. Trạng thái cài Dev Client, render, bàn phím, camera/GPS, video, map và bộ nhớ còn cần thử trên điện thoại.

`origin` trỏ đến repository của `tungnvse182691`. Nếu owner xác nhận đây là đích được phép, lệnh xuất bản nhánh là `git push origin khoa`. Các checkpoint hiện lưu cục bộ.
