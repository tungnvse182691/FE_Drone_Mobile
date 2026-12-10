# Operator — Mở xem video đã nộp và giao diện player

- Phạm vi: `IMPLEMENT_AND_SELF_REVIEW`, Mobile Operator, xem video đã nộp và hiển thị thẻ Điểm tiếp cận. FE `main`, mốc `037dc4a`; BE `7b7d81545ec727ba8b37f5d651dee656de20a3c4`, chỉ đọc.
- Không đụng luồng nộp dữ liệu, video gốc, quyền Operator, các vai trò khác, cache người dùng ngoài vùng xem tạm hiện có hoặc cấu hình native.

## Nguyên nhân và thay đổi

- Trước đây, màn chi tiết gọi `downloadOperatorVideo`, tải toàn bộ MP4 vào tệp tạm, đối chiếu lại quyền rồi mới gắn player. Đóng player giải phóng tệp tạm; mở lại phải tải lại. Đây là nguyên nhân chờ đã xác định từ source; chưa đo độ trễ Ubuntu, storage, tốc độ ghi tệp hoặc thời gian giải mã clip cụ thể.
- `UploadsController.cs:189` và `UploadService.cs:355` tại SHA BE đã pin xác nhận `GET /files/{fileId}/content` kiểm quyền và trạng thái `VERIFIED`, trả `206`, `Content-Range`, `Accept-Ranges` khi Range hợp lệ, và `private, no-store`. Preview là API riêng và chỉ phát bản preview khi `READY`; bản sửa phát bản gốc qua endpoint đã xác thực.
- FE kiểm task/dataset/file và thử `bytes=0-0`, chỉ cấp nguồn phát trực tiếp sau khi phản hồi `206` hợp lệ. Nếu máy chủ trả `200` đúng MIME/kích thước, hủy probe và dùng luồng tải tạm đã có. Lỗi quyền hoặc Range không hợp lệ không mở video. Bearer nằm trong header trong bộ nhớ; không tạo URL công khai hoặc cache video lâu dài.
- Thanh tải nằm trong hàng video, có X để hủy, báo phần trăm theo byte khi biết tổng dung lượng; trạng thái chưa biết tổng không có số phần trăm. Bấm liên tiếp không mở trùng; hủy, đóng hoặc rời màn dọn request/player theo vòng đời.
- Player căn giữa, đo vùng hiển thị và dùng kích thước track khi có, giữ `contain` và giao xoay metadata cho native. Giữ điều khiển native và chuyển toàn màn hình bằng cơ chế hiện có; nút Back thoát toàn màn hình trước. Chưa có file nguồn để kết luận viền đen của clip 19 MB có sẵn trong khung hình hay do cách thiết bị hiển thị.
- `GET /survey-tasks/{id}/work-package` (`SurveyV2Controller.cs:184`) dùng `SurveyTaskWorkPackage` với `AccessPoint` tùy chọn (`AssessmentDtos.cs:29`). Màn chi tiết ẩn cả thẻ khi kết quả không có điểm hoặc trả `null`; giữ tọa độ và Google Maps khi hợp lệ, thông báo tọa độ không hợp lệ, trạng thái tải, lỗi API và nút thử lại.

## Kiểm thử và nghiệm thu

- `npm run typecheck` — PASS.
- `node --test --test-reporter=dot tests/operator-video-playback.test.cjs tests/operator-video-viewer.test.cjs tests/operator-video-orientation.test.cjs tests/a54c806-lifecycle.test.cjs tests/a54c806-video.test.cjs` — 58/58. Bao gồm Range hợp lệ không ghi tệp, fallback, lỗi quyền và phản hồi sai, hủy, bấm trùng, đóng player, tỷ lệ ngang/dọc/4:3 và Back trong fullscreen.
- `node --test --test-reporter=dot tests/wave1-drone.test.cjs tests/operator-ui06-crew.test.cjs` — 62/62. Kiểm tra có điểm hợp lệ và mở đúng tọa độ trên Google Maps, điểm `null` hoặc không có thuộc tính, tọa độ sai và lỗi đọc gói có thể thử lại.
- Windows, Node `v22.15.1`: `node --test --test-concurrency=4 tests/*.test.cjs` — 3083/3084. Một lỗi harness Crew đã có tại `037dc4a`: thiếu `repairDraftInputMessage` trong test mapper; không thay đổi code/test Crew. `git diff --check` — PASS.
- Android, ảnh sau fix, HTTP trên Ubuntu, thời gian đến khung hình đầu tiên trước/sau và Android 9 trên bản sửa: `NOT_RUN`. Owner tự mở clip 19 MB để đo, tua và kiểm tra đóng/mở, hủy, mất mạng; kiểm tra clip ngang, dọc, 4:3 và xoay/thoát fullscreen. Ảnh owner cung cấp là hiện trạng trước sửa.
