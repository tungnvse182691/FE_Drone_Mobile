# Crew Mobile · Trang chủ và Công việc

Ngày 14/12/2026 · Bố cục đã được chọn · Đặc tả chờ trưởng nhóm duyệt trước bước Plan

[Nguyên tắc chung](../constitution.md) · [Trang chủ](../../../app/%28crew%29/home.tsx) · [Công việc](../../../app/%28crew%29/tasks.tsx) · [Điều hướng Crew](../../../app/%28crew%29/_layout.tsx) · [API Crew](../../../src/api/crewApi.ts)

## 1. Kết quả Crew cần đạt

Khi mở app, Crew thấy việc đến hạn hôm nay, nhận ra việc đã quá hạn và có thể mở đúng nhiệm vụ. Khi cần tìm việc khác, Crew dùng danh sách gồm cả việc chưa có hạn, việc đã xong và lịch sử. Không đổi cách nhận, chụp, đo, sửa, nộp hay đồng bộ.

**Đã chốt** · Ưu tiên công việc hôm nay, đầu trang gọn, lịch tuần theo hạn, tiến độ và danh sách. Chỉ thanh điều hướng dưới dùng kính mờ. Dùng bảng màu Web Hoàng Hải ở cả hai chế độ. Chỉ xem trên Chrome ở chiều rộng 390 CSS px. Không chạy máy ảo.

**Chi tiết đề xuất để duyệt** · Các mục dưới quy định cách chọn ngày, tính tiến độ, hiển thị dữ liệu chưa tải đủ và kiểm thử trên Chrome.

### Thứ tự bàn giao do trưởng nhóm yêu cầu

1. Dừng trước khi viết code để trưởng nhóm chuyển sang Sol 6.2. Áp dụng [UI/UX Pro Max](../../../.agents/skills/ui-ux-pro-max/SKILL.md) cho cả mẫu và ứng dụng.
2. Sau khi được tiếp tục, làm [Task 1](../plans/2026-12-14-crew-home-tasks.md) với hai màn mẫu có thể thao tác, dữ liệu minh họa tách biệt, không truy cập tài khoản hoặc API thật. Các mô tả về API và quyền ở dưới là ràng buộc cho lần tích hợp sau.
3. Mở mẫu để trưởng nhóm thử. Nhận phản hồi và chỉnh mẫu. Chỉ chuyển sang mã ứng dụng và API khi trưởng nhóm duyệt mẫu đã chỉnh.

## 2. Trang chủ

| Thứ tự | Nội dung nhìn thấy | Khi thao tác |
| --- | --- | --- |
| 1 | Logo Hoàng Hải, tên và mã nhân viên, thông báo và nút đổi giao diện. Không dùng ảnh nền lớn đẩy công việc xuống dưới. Mặc định tối, ghi nhớ lựa chọn trên Chrome bằng roadguard.theme. | Mở thông báo hiện có. Đổi sáng hoặc tối chỉ trong giao diện đã chuyển đổi. |
| 2 | Tuần từ thứ Hai đến Chủ nhật, tháng và năm. Hôm nay có dấu riêng, ngày đang xem có nền nhấn và trạng thái được chọn cho trình đọc màn hình. | Chọn ngày để lọc theo hạn. Đổi tuần giữ cùng thứ, Hôm nay trở về ngày hiện tại. Chạm lại ngày đang chọn để bỏ lọc. |
| 3 | Tiến độ theo ngày đang xem hoặc phạm vi đã tải nếu bỏ lọc. Một dòng số và một thanh cùng ngữ nghĩa. | Đọc được cả bằng chữ. Không dùng hình trang trí mô phỏng tiến độ. |
| 4 | Các lối vào Nhận việc cần xác nhận và Chọn nhiệm vụ để chụp ảnh. Dùng cùng một hàng nếu đủ chỗ. | Giữ đích nhận việc và chọn nhiệm vụ hiện có. Không mở thẳng camera khi chưa chọn việc. |
| 5 | Việc đến hạn trong ngày, lối xem quá hạn và chưa có hạn độc lập với lịch. Chọn Quá hạn hoặc Chưa có hạn thay thế bộ lọc ngày, không nhân đôi danh sách. | Chọn thẻ để mở chi tiết đúng dự án. Xem tất cả mở Công việc và bỏ giới hạn ngày. Có thể tải tiếp khi còn trang. |
| 6 | Trang chủ, Công việc, Đồng bộ, Hồ sơ. Icon kèm nhãn, vùng chọn rõ. | Giữ nguyên đích và hành vi phím trở lại. Chừa khoảng cuối theo chiều cao thật của thanh và vùng an toàn. |

Ở chiều rộng 390 px, ưu tiên nhìn thấy tên việc hoặc trạng thái danh sách ngay ở khung đầu khi cỡ chữ mặc định. Lịch bảy ngày có vùng chạm 48 px. Nếu thiếu bề ngang, cho cuộn ngang riêng dải ngày và tự đưa ngày được chọn vào vùng nhìn thấy. Không thu nhỏ chữ để nhét đủ bảy cột.

## 3. Công việc

- Thanh tìm kiếm theo mã, tải lại và bộ lọc. Giữ tìm kiếm có độ trễ và tìm theo định danh mà Mobile đã hỗ trợ. Không thêm tham số ngày lên máy chủ.
- Giữ ba nhóm Chưa hoàn thành, Hoàn thành, Khác. Giữ lọc theo tiếp nhận, cần bổ sung và chế độ. Không dùng số của nhóm khác khi bộ lọc thay đổi.
- Giữ nhóm hạn và thứ tự hiện có của `crewTasksDueGroups`. Không lặp lịch tuần trên màn này. Giữ hoạt động khôi phục nháp cục bộ riêng, không tính nháp thành việc mới.
- Mỗi hàng có tên công việc, trạng thái, mã rút gọn có cách xem đầy đủ, loại nhiệm vụ, vị trí nếu có và hạn. Không bịa tên tuyến từ mã. Khi thiếu thông tin mở chi tiết, nêu lý do và cho tải lại.
- Mở chi tiết rồi quay lại giữ tab, bộ lọc, nội dung tìm và vị trí cuộn khi danh sách còn hợp lệ. Không để dữ liệu tài khoản cũ hiện trong phiên mới.

## 4. Số liệu và lịch

Đối chiếu mã Mobile `5c8bcbe` với BE `origin/develop` tại `355e70daf2a347d752fe239c65403ea6c8379d02`. Đây là kiểm tra mã nguồn, chưa có HTTP thực.

| Nguồn | Hệ quả ở giao diện |
| --- | --- |
| `RoadGuardSystem.API/Controllers/InspectionTasksController.cs`, hàm `List` | Dùng lại `GET /api/v1/me/inspection-tasks` theo phiên Crew. Có cursor, limit, status, mode, search, acceptance, statusGroup. Không có tham số lọc tuần. |
| `RoadGuardSystem.Repositories/Implementations/Inspections/InspectionTaskReadRepository.cs`, dòng 50–64 | Kết quả sắp theo hạn và mã phân công. Nhóm chưa xong gồm mới giao, đã nhận, đang thực hiện, cần bổ sung và đã gửi. Lịch sử từ chối được truy vấn riêng theo tiếp nhận. |
| `crewInboxOptions`, `useCrewInbox`, `crewTaskIsComplete`, `crewTasksDueGroups` | Giữ truy vấn, kiểm phiên, tách môi trường, loại lặp và phân trang hiện có. Dùng hạn `dueAt` qua `due_label`, theo Asia/Ho_Chi_Minh. Không lấy ngày tạo làm hạn. |

1. Trang chủ dùng tập nhiệm vụ đã tải của chính trang, lọc ngày ở Mobile. Phân nhóm theo quy tắc BE. Loại lịch sử, yêu cầu bị từ chối, đã hủy và trạng thái chưa biết khỏi phép tính. Lịch sử từ chối đi qua bộ lọc Đã từ chối hiện có (`acceptance=REJECTED`, bỏ mode, status, statusGroup). Nhóm Khác dùng kết quả máy chủ. Không tự đưa lịch sử vào nhóm này.
2. Tử số là nhiệm vụ hoàn thành. Mẫu số là số đã hoàn thành cộng số chưa hoàn thành trong cùng ngày và cùng phạm vi. Hồ sơ đã gửi vẫn chờ duyệt, hiển thị nhãn Đã gửi hồ sơ, không nhắc nộp lại. Đếm theo nhiệm vụ, không đếm ảnh hoặc lỗi trong gói.
3. Khi tải đủ và mẫu số dương, hiển thị số hoàn thành trên tổng và thanh tỷ lệ. Nếu còn trang, chỉ hiện số đã tải và Tải thêm, không hiển thị phần trăm toàn ngày. Nếu không có mẫu số, ẩn thanh. Chưa có việc khớp trên trang đầu không đồng nghĩa hôm đó trống.
4. Ngày mặc định là hôm nay theo UTC+7. Khi chọn Quá hạn hoặc Chưa có hạn, tính trên tập đã lọc và ghi đúng tên phạm vi. Quá hạn theo thời điểm thật, không theo ngày được chọn. Hạn thiếu hoặc sai định dạng đi vào Chưa có hạn. Khi trở lại sau nửa đêm, cập nhật mốc hôm nay và giữ ngày người dùng đã chủ động chọn.
5. Không dùng tiến độ nhiệm vụ để chỉ trạng thái tải ảnh. Tab Đồng bộ giữ nguyên. Không bổ sung API, không tải tất cả các trang ngầm, không lấy chi tiết từng dòng chỉ để trang trí.

## 5. Lỗi, quyền và môi trường xem thử

| Tình huống | Kết quả mong đợi |
| --- | --- |
| Đang tải lần đầu | Giữ cấu trúc giao diện, có chỉ báo tải. Tránh hiển thị số 0 tạm. |
| Tải đủ và trống | Nêu phạm vi đang lọc và cho về hôm nay, bỏ lọc hoặc xem tất cả. |
| Mất kết nối hoặc lỗi trang tiếp | Giữ phần dữ liệu hợp lệ cùng phiên nếu luồng hiện tại cho phép. Ghi rõ chưa cập nhật, cho thử lại. Không tính phần chưa biết. |
| Sai phiên, mất quyền, đổi tài khoản | Giữ kiểm tra quyền và điều hướng thật. Không giữ lại thẻ, tên hoặc số liệu từ tài khoản trước. |
| Chrome không có khả năng native | Cô lập đúng import gây lỗi sau khi tái hiện. Không giả GPS, chữ ký, biên nhận, phiên đăng nhập hoặc đồng bộ thành công. Không gọi ghi dữ liệu khi xem thử. |

Ưu tiên dùng chung phần trình bày React Native. Kiểm tra đường nạp từ layout đến SQLite, SecureStore, bộ chọn ngày, WebView và camera. Chỉ tách phần phụ thuộc nền tảng đã chứng minh cần tách. Bản mẫu luôn dùng dữ liệu thử có nhãn và nằm ngoài các route được bảo vệ. Khi tích hợp, nếu thiếu phiên QA thì báo chưa kiểm được luồng thật.

## 6. Điều kiện nghiệm thu

- Đổi ngày, đổi tuần qua ranh giới tháng hoặc năm, về hôm nay, mở việc quá hạn và chưa có hạn. Kiểm mốc UTC+7 trước và sau nửa đêm.
- Thử danh sách chỉ có lịch sử, đã gửi chờ duyệt, còn trang nhưng chưa có việc trong ngày, lỗi tải thêm và kết quả trùng. Kiểm tử số, mẫu số và nút tải thêm.
- Kiểm tra tìm kiếm, nhóm trạng thái, bộ lọc, vào chi tiết rồi trở về, hai lối tắt, bốn tab và đổi giao diện. Không gửi lệnh thật trong kiểm thử bố cục.
- Chỉ kiểm Chrome sáng và tối ở chiều rộng 390 CSS px. Xác minh viewport thực ở cả Playwright và Chrome DevTools. Thử cỡ chữ tăng, tên tuyến dài, bàn phím, cuộn đến cuối và điều khiển bằng phím. Không chồng chữ, che nút, tràn trang hoặc xuất hiện lỗi đỏ.
- Khi tích hợp ứng dụng, chạy kiểm tra kiểu, kiểm thử hồi quy theo phạm vi và bundle Web. Ghi rõ kiểm tra giao diện độc lập, phiên thật, HTTP và thiết bị đã chạy đến đâu. Không lấy kết quả Chrome làm nghiệm thu native.
