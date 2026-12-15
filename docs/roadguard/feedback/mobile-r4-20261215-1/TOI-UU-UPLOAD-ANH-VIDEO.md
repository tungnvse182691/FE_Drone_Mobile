# Tối ưu tải ảnh Crew, Reporter và video Drone B6

**PROPOSED · Hướng triển khai cho BE và Mobile.** Dùng các API đang có. Các con số về số luồng và thời gian chờ là cấu hình khởi điểm để đo. Chưa thay đổi dịch vụ hay ứng dụng. Xem thêm [quy tắc về ảnh, M07 và clip thay thế](RA-SOAT-API-MOBILE-R4-20261215.md).

## 1. Điểm nghẽn đã kiểm tra

Đối chiếu working tree BE `anh@add85b31` và Mobile `anh-new@e47aa1a`, gồm cả thay đổi chưa commit. Đường dẫn dưới đây tính từ gốc từng repo.

| Phạm vi | CURRENT_VERIFIED qua mã nguồn | Hệ quả |
|---|---|---|
| BE dùng chung | `RoadGuardSystem.API/Workers/UploadVerificationWorker.cs` và `RoadGuardSystem.Services/Files/UploadVerificationRound.cs` xử lý một ID mỗi lượt. Ngoài Development, chu kỳ mặc định 30 giây. Worker đăng ký khi có cấu hình endpoint MinIO. | Một worker, không có tệp khác, xử lý nhanh hơn chu kỳ và cả bộ đã vào hàng chờ cùng lúc thì từ lúc bắt đầu ảnh đầu tới lúc bắt đầu ảnh cuối cách 150 giây cho 6 ảnh, 270 giây cho 10 ảnh. Chưa tính chờ lượt đầu, truyền và đọc tệp. Đây là tính toán theo mã. |
| Crew | `src/hooks/useCrewR4TaskFlow.ts` chờ từng ảnh. `src/api/crewR4EvidenceUpload.ts` chờ 0,5 + 1 + 1,5 giây ngoài thời gian HTTP rồi báo còn xác minh. | Ảnh đầu chưa xong có thể ngắt cả lần đồng bộ. |
| Reporter | `src/store/reporter.ts` lưu liên kết ảnh, gửi từng cặp và sau đó chờ đủ trạng thái. API riêng trong `src/api/uploads.ts`. | Đã có hai lượt truyền đồng thời. Ưu tiên cải thiện BE, đo trước khi tăng thêm. |
| Operator | `src/api/droneB6Api.ts` gửi tuần tự, xin đến 50 URL một lần, giữ URL trong bộ nhớ nhưng không xét hạn trước mỗi PUT. Sau Complete chỉ đọc M28 một lần. `droneStorageTransfer.ts` giới hạn 120 giây cho mỗi PUT. | Chưa tận dụng truyền song song. 50 phần 8 MiB ở 3,56 Mbps mất khoảng 15 phút 43 giây, trong khi URL mặc định chỉ có hiệu lực 15 phút hoặc ngắn hơn nếu phiên sắp hết hạn. |
| MinIO | PUT trực tiếp bằng URL ký. BE ghép và đọc lại tệp để kiểm SHA-256, kích thước, MIME. Sau M18, worker GPS đọc MP4 phục vụ phân tích. | Phải đo riêng thời gian truyền, xác minh và kiểm GPS. Chưa có số đo quy trách nhiệm cho MinIO. |

## 2. BE ưu tiên xử lý hàng chờ xác minh

1. Giữ trạng thái `VERIFYING` trong DB làm nguồn phục hồi. Phát tín hiệu đánh thức worker sau khi Complete đã commit. Khi còn việc sẵn sàng, lấy ngay tệp tiếp theo. Quét dự phòng theo lô nhỏ, ví dụ sau 2–5 giây lúc rảnh, để nhặt việc khi mất tín hiệu hoặc khởi động lại. Không phụ thuộc vào hàng chờ chỉ nằm trong RAM.
2. Bước đầu có thể giữ một worker và bỏ khoảng chờ giữa các tệp. Khi chạy nhiều tác vụ, phân luồng ảnh và video để ảnh không phải xếp sau một MP4 lớn. Thử tối đa 2 ảnh và 1 video trên mỗi cụm thử nghiệm, đo CPU, RAM, I/O và thời gian chờ. Bảo đảm video vẫn được phục vụ khi có nhiều ảnh.
3. Trước khi chạy đồng thời, bảo đảm chỉ một tiến trình nhận quyền xử lý một upload tại một thời điểm, kể cả nhiều replica. Quyền xử lý có hạn và có thể phục hồi khi worker chết. Mỗi tác vụ dùng scope DB riêng. Không giữ giao dịch SQL trong lúc đọc đối tượng. Lỗi tạm lùi lần thử tiếp theo, không để một tệp lỗi chặn cả hàng hoặc lặp liên tục.
4. Trong `RoadGuardSystem.Repositories/Implementations/Files/UploadPersistenceService.cs` đoạn cấp URL và Complete đang truy vấn từng phần trong vòng lặp. Đọc các phần cần thiết theo lô và tra theo số phần, giữ kiểm tra quyền, ETag, phiên bản, số lượng và chống ghi trùng. Đo số truy vấn và thời gian M26, M27 trước/sau.
5. Giữ 8 MiB theo hợp đồng hiện tại. `UploadService.ValidOptions` và `ReporterEvidenceService` kiểm tra kích thước này. Giữ kiểm chứng toàn vẹn và tách lỗi lưu trữ tạm thời khỏi tệp sai. Kiểm tra đường truyền nội bộ BE–MinIO nếu thời gian đọc lại cao.

## 3. Mobile xử lý ảnh

- **Crew** sử dụng bản nháp và phiên đã có. Kiểm tra nguồn ký đúng trình tự, giữ khóa theo tài khoản, thiết bị, nhiệm vụ, phân công, vòng, lỗi và mã ảnh. Chỉ song song hóa các lần truyền độc lập sau khi ảnh đã được phép tải. Thử 2 ảnh, giảm còn 1 khi máy thiếu bộ nhớ hoặc mạng yếu. Không đọc cả bộ ảnh vào RAM. Khi ảnh A vào `VERIFYING`, lưu tiến độ, giải phóng bộ nhớ và chuyển sang ảnh C nếu còn chỗ. Dùng một bộ lập lịch đọc trạng thái với khoảng chờ tăng dần. Không giữ chỗ truyền trong khi chờ GET.
- **Giảm thời gian chờ cuối chuyến** bằng cách thử tải nền bộ trước đã khóa khi có mạng và được phép. Chỉ thực hiện nếu đã cố định mã dòng, nguồn, pha và quyền. Không gửi M07 sớm. Nếu chưa bảo đảm được ràng buộc này, chỉ bắt đầu upload sau khi Crew xác nhận nộp. Offline luôn lưu cục bộ trước.
- **Reporter** giữ API riêng M20–M24 và hai luồng hiện có. Nếu thấy một ảnh chậm làm luồng còn lại rảnh, thay cách chờ theo cặp bằng lấy ảnh tiếp theo ngay khi trống chỗ. Gắn ảnh theo ID và thứ tự chọn. GPS của lỗi lấy từ ảnh đầu người dùng chụp, kể cả khi ảnh thứ hai tải xong trước. Giữ nháp khi bổ sung cùng mã báo cáo.
- Không đổi byte sau khi ký hoặc tính checksum. Nếu cần giảm dung lượng, thử cấu hình JPEG ngay lúc chụp, trước ký, so độ rõ vết nứt và kiểm tra GPS với ảnh gốc trước khi chấp thuận. Không tự giảm chất lượng ảnh bằng chứng trong hàng chờ.
- Chỉ gửi M07 hoặc báo cáo khi tất cả ảnh thuộc dòng đã có metadata hợp lệ, đúng nguồn. Mất phản hồi sau nộp thì đối soát trước khi đọc lại ảnh. Không truyền lại ảnh đã xác minh. Giữ nguyên điều kiện 3–5 ảnh mỗi bộ Crew, khóa ảnh trước và quy tắc chốt nhiệm vụ.

## 4. Mobile xử lý MP4 theo chặng

1. Giữ MP4 gốc. Tính SHA-256 bằng hàm native khi có, đo riêng thời gian chuẩn bị. Đọc theo khoảng từ tệp, không chuyển Base64, không đọc toàn bộ MP4 vào RAM. Dùng M25 và kích thước phần do BE cấp.
2. Thử hai PUT đồng thời cho một clip, mỗi phần có vị trí đọc riêng. Chỉ tăng lên ba nếu tốc độ hữu ích tăng và bộ nhớ ổn định. Giảm còn một nếu nhiều timeout. Giới hạn tổng trên thiết bị, không nhân số luồng theo số chặng. Xếp các clip theo đúng nhiệm vụ và chặng. Không đợi GPS của clip trước mới truyền clip sau nếu nhiệm vụ vẫn cho phép.
3. M26 xin trước 4–8 URL, bổ sung khi gần hết, cân đối theo tốc độ đã đo và `expiresAt`. Chỉ làm mới các phần chưa xong. Xử lý riêng URL hết hạn, mất quyền và phiên hết hạn. Giữ URL ký ngoài nhật ký bền vững. PUT thẳng tới storage, không chuyển Bearer của API.
4. Lưu từng ACK và ETag bằng một đường ghi tuần tự để hai phần về ngược thứ tự không ghi đè nhau. Khi mất mạng hoặc đóng ứng dụng, khôi phục phiên đúng tài khoản, tệp, checksum, chặng và phiên bản. Nếu mất quyền đọc tệp, yêu cầu chọn lại đúng MP4 và đối chiếu trước khi tiếp tục. Khi phiên còn hiệu lực, chỉ truyền phần thiếu ACK. Không tự truyền lại toàn bộ khi chưa đối soát.
5. M27 chạy một lần khi đủ số phần và byte. Sắp ETag theo số phần, giữ nguyên khóa khi phát lại cùng lệnh. M28 tự đọc lại khi còn xác minh, ví dụ 1, 2, 4, 8 rồi tối đa 15 giây mỗi lượt khi màn hình hoạt động. Lưu trạng thái khi app bị dừng, tiếp tục khi mở lại. M29 kiểm metadata, sau đó M18 gắn đúng chặng, làm mới ETag nhiệm vụ khi cần. M19 xác nhận độ phủ. Lỗi worker không bắt Operator chọn lại MP4.
6. Hiển thị riêng “Đang chuẩn bị”, “Đã truyền 72/96 phần”, “Máy chủ đang xác minh” và “Đang kiểm tra GPS”. Tốc độ tính từ byte mới đã xác nhận trên thời gian thực. Không hứa tiếp tục truyền khi hệ điều hành dừng app nếu chưa kiểm thử cơ chế nền native.

## 5. Đo và nghiệm thu

800 MB thập phân có 6.400 megabit, tương ứng 96 phần ở 8 MiB. Tốc độ hữu ích là số byte gốc được xác nhận chia cho thời gian truyền, đã tính cả thời gian thử lại. Để truyền trong 10 phút cần 10,67 Mbps, trong 5 phút cần 21,33 Mbps. Cần thêm thời gian cho chuẩn bị, xác minh và kiểm GPS. Với nhiều clip, tính tổng dung lượng chia cho thông lượng thực của đường truyền.

| Ca | Kiểm tra |
|---|---|
| Ảnh Crew 3, 6, 10 tệp và Reporter nhiều ảnh | Ghi riêng thời gian ký, PUT, Complete, chờ worker, đọc xác minh, nộp hồ sơ. Ảnh đầu chờ vẫn tải tiếp ảnh sau. Đảo thứ tự ACK không đổi GPS hoặc pha. |
| MP4 800 MB trên cùng máy và mạng | So 1, 2, 3 PUT, mỗi chế độ ít nhất 3 lượt, thay đổi thứ tự. Ghi trung vị, tốc độ hữu ích, RAM đỉnh, số byte gửi lại, thời gian băm, chờ BE và GPS. Chọn số luồng thấp nhất cho tốc độ gần tốt nhất. |
| Lỗi truyền và phục hồi | Mất mạng phần 72, mất phản hồi Complete, URL hết hạn, dừng app, đổi tài khoản. Không mất ACK, không nhầm nguồn, không tạo clip trùng. |
| Tải hỗn hợp | Trong lúc xác minh MP4 gửi thêm 10 ảnh, kiểm độ trễ từng ảnh và khả năng hoàn thành video. Dừng và khởi động lại worker giữa chừng. Kiểm tra không xác minh trùng, tệp sai checksum bị chặn. |

**Kiểm tra cục bộ hiện tại** — Dùng hàm Mobile thật với nguồn giả lập kích thước 800.000.000 byte và API mô phỏng. Đỉnh một PUT. Khi phần 72 lỗi hết lượt thử, giữ 71 ACK. Mở lại với tiến độ đã lưu chỉ gửi 25 phần còn thiếu. Khi chờ xác minh xong, lượt sau không PUT lại. Với 6 ảnh Crew mô phỏng, ảnh đầu báo đang xác minh khiến 5 ảnh còn lại chưa được xử lý trong lượt đó. 40/40 ca sẵn có về Crew, Drone và Reporter đạt. Đây là kiểm tra logic, chưa đo thông lượng thật trên điện thoại hoặc server triển khai.

**Dữ liệu đo** — Dùng mã tương quan và thời gian từng pha. Không ghi URL ký, token, GPS hay nội dung tệp vào log. So sánh trên cùng máy, cùng tệp và mạng, có cả Wi-Fi và mạng di động. Không kết luận tốc độ MinIO dựa trên một lần bấm gửi.
