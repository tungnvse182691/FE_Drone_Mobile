# Mobile R4 · Bàn giao lần 1 sau phản hồi API

**Gửi nhóm Mobile và Codex của nhóm.** Đây là phản hồi đầy đủ cho 9 mục trong `API-CAN-BO-SUNG.md` và các quyết định tiếp theo về Crew, Operator, Reporter, ảnh và video. Có thể bắt đầu ngay trên repo Mobile. Các phần cần BE thay đổi chỉ dựng bằng dữ liệu giả trong kiểm thử và màn phát triển cho đến khi có hợp đồng tương ứng.

| Tài liệu trong gói | Dùng khi nào |
|---|---|
| [Rà soát API và 9 phản hồi](RA-SOAT-API-MOBILE-R4-20261215.md) | Mục 1 xử lý bốn vấn đề quan trọng. Mục 2 bổ sung FIELD, danh sách drone và độ phủ. Mục 3 trả lời từng đề xuất theo thứ tự file gốc. |
| [Danh sách việc, API và ca nghiệm thu](MOBILE-R4-CHECKLIST.yaml) | Dùng để giao việc theo chức năng. Tra 33 operationId, phương thức và đường dẫn ở cuối file. Đây là checklist, không dùng để sinh client. |
| [Tối ưu ảnh và MP4](TOI-UU-UPLOAD-ANH-VIDEO.md) | Đo riêng thời gian gửi, chờ xác minh và xử lý GPS. Số luồng truyền là thông số thử nghiệm. |

**Mốc đối chiếu** — Mobile `anh-new@e47aa1a`, BE `anh@add85b31` cùng phần thay đổi cục bộ. Repo Mobile đã có `docs/roadguard/r4/MOBILE/openapi.yaml` phiên bản `4.1.0-fe-handoff.4`. Giữ bản đó để tra giao thức hiện có. Không chép đè thư mục tài liệu FE. Các ví dụ cũ về nhận trước tải sau, chọn SRT và sửa ảnh trước sau xác nhận không còn là mục tiêu nghiệp vụ. Giữ B6 ở mức `MOCK_ONLY_B6` của bộ bàn giao cho tới khi có kết quả tích hợp. Không tự tạo endpoint, trường bắt buộc hoặc mã lỗi mới.

## Giao việc trong sprint

| Nhóm | Mobile có thể làm ngay | Phần phải chờ BE để nối thật |
|---|---|---|
| Crew nhận việc | Sửa GET thứ hai M06, kiểm hash và lưu riêng. Dựng màn tải có tiến độ, tải tiếp phần thiếu, khóa Nhận khi offline. | Chuẩn bị đủ gói khi còn OFFERED, kiểm phiên bản và kích hoạt M03. Trên BE cũ M05/M06 cần nhận trước. Chỉ mô phỏng thứ tự mới, không gọi thử bằng quyền khác hoặc tự nhận để tải. |
| Crew chụp ảnh | Khóa bộ trước tại UI và nơi lưu, phục hồi sau khi tắt app. Kiểm giới hạn từng bộ. | Đồng bộ kiểu của bốn trường Max trong M05. Giá trị 5 đã có ở mã BE được rà. Không cần đợi để làm khóa ảnh. |
| Crew nộp kết quả | Sửa cách lưu bản nháp, phục hồi qua M08, đọc kết quả từng dòng và giữ đúng khóa. | Phân biệt lỗi tạm và lỗi dứt điểm trong M07. M08 phải trả đúng điểm FIELD còn thiếu. |
| Drone | Làm UI chọn MP4, thay clip đúng chặng, phân trang M32, hai mép đường, phục hồi upload. Dùng mẫu thử B6. | BE chuẩn hóa yêu cầu thay cũ, chặn tệp rời B6, xác nhận tên máy, kiểm MP4 thật và worker GPS. |
| Reporter và danh sách | Ánh xạ assignedAt, tải ảnh Reporter bằng quyền chính chủ, hiển thị thông tin có thật. Giữ chữ cái thay avatar. | Nhãn tuyến, hạn chuyến, mã công khai, ảnh nhỏ và KPI chưa được cam kết. Không để các mục này chặn luồng chính. |
| Hiệu năng | Đo và thử hai lượt truyền độc lập, lưu tiến độ, tách truyền byte khỏi chờ xác minh. | BE giảm chờ giữa các tệp. Cả hai bên đo lại trên cùng thiết bị, tệp và mạng trước khi kết luận. |

## Quy tắc không được làm sai

1. **Nhận toàn bộ nhiệm vụ Crew.** SURVEY, MEASURE, FIELD và NORMAL đều phải chuẩn bị đủ gói, nhận online thành công, lưu được dữ liệu kích hoạt rồi mới làm offline. Trước nhận, ảnh lưu riêng và chưa mở xem. Nếu PM đã đổi người, A mất quyền, B chỉ được nhận sau khi chuẩn bị lại. Chỉ một lượt đổi trước nhận, kể cả khi A từ chối. Mất phản hồi khi nhận thì kiểm M02 trước. Vòng NORMAL tiếp theo tải dữ liệu của vòng mới, không nhận lần hai.
2. **Ảnh theo lỗi, lần đi và vòng.** Khảo sát hoặc đo cần 3–5 ảnh. Khi sửa cần 3–5 trước và 3–5 sau. Dùng lại bộ trước vừa đo nếu cùng lần đi. Xác nhận bộ trước khi đã kiểm được tệp và chữ ký. Từ đó khóa thêm, xóa, thay và đổi thứ tự, kể cả khi khởi động lại. Chỉ mở bước sau khi đã xác nhận bộ trước và hoàn thành thao tác sửa. Không bổ sung ảnh sau khi chốt chuyến.
3. **Fast Track và NORMAL.** Fast Track dùng chính sách ghim lúc giao. Mobile tính thể tích từ ba số đo đã quy đổi sang mét, kiểm đủ ngưỡng áp dụng và checklist. Giữ GPS trước, không gửi GPS sau. Giờ bắt đầu và kết thúc lấy từ ảnh cuối đã ký của từng bộ tương ứng. NORMAL gắn ảnh theo đúng lỗi. Trên 60 đến 120 m cảnh báo PM, trên 120 m chặn nộp và giữ nháp. Không dùng khoảng cách để tự ghép hoặc tách hồ sơ. Trễ sau khi nhận vẫn đồng bộ, hiển thị trễ theo kết quả BE.
4. **Gửi lại.** Lần đầu không cần gọi M08 trước mọi M07. Nếu M07 đã gửi nhưng chưa biết kết quả, tra M08 trước cả việc mở lại ảnh. Không liên lạc được thì giữ chờ. Nếu đối soát thành công và chưa có biên nhận thì phát lại nguyên lô, đúng khóa và nội dung. Khi đã có RETRY, chỉ tạo lô và khóa mới cho dòng còn chờ sau khi nguyên nhân được xử lý. Giữ clientResultId. ACCEPTED thì bỏ qua, REJECTED thì dừng tự gửi và hiện lý do. Không coi HTTP 200 là thành công cả lô.
5. **Hồ sơ bị từ chối.** Giữ bản gốc chỉ đọc. Nếu đã sửa mà tệp trước thực sự mất, lưu thông tin đối soát và báo trưởng nhóm. Chưa có ngoại lệ cho phép thay ảnh trước bằng ảnh hiện trạng hoặc tự đóng gói thiếu. Xác minh hiện trạng là yêu cầu riêng do PM giao. FIELD phải đủ từng điểm trước M09. NORMAL kiểm hai danh sách còn thiếu và dùng đúng requiredResultIds vòng hiện hành cho M10. Khôi phục lệnh chốt bị mất phản hồi riêng với dữ liệu đã nhận.
6. **Reporter.** Mỗi lỗi một reportId. GPS lấy từ ảnh chụp đầu, giữ thứ tự khi tải song song. Thêm lỗi tạo reportId mới. Bổ sung M14 giữ nguyên reportId và dùng đúng phiên bản. Tách dữ liệu và ảnh lưu theo tài khoản. Không áp yêu cầu 3–5 ảnh của Crew sang Reporter.
7. **Operator.** Chỉ chọn MP4 gốc có sẵn trên điện thoại, không chọn SRT/GPS rời, không chuyển mã. M18 gắn đúng legId sau khi xác minh tệp. Thay clip theo yêu cầu PM dùng replacesClipId. Bay bù dùng legId con. Sau 202 đọc M19, chỉ complete=true mới kết luận đủ độ phủ. Nếu xử lý hệ thống lỗi thì không yêu cầu tự động bay lại.

### Ca bản đồ B6 dùng chung với Web

Một nhiệm vụ, một Operator. Tuyến 9.000 m có các đoạn 0–2.600 m rộng 3 m, 2.600–3.400 m rộng 4 m và 3.400–9.000 m rộng 5 m. Với một dải liên tục có ba chặng 0–3.000, 3.000–6.000 và 6.000–9.000 m, một clip hiện hành mỗi chặng. Mốc đổi rộng không tự tách chặng. Nếu có dải khác thì dùng chặng BE đã giao theo khoảng thực, không suy số dải từ bề rộng.

M15 mở danh sách, M16 lấy route.centerline, route.sections và legs từ bản giao. Vẽ hai nét mở cách tim mỗi bên 1,5 m, 2 m, 2,5 m theo từng đoạn, tính theo mét rồi đổi sang [kinh độ, vĩ độ]. Không tô kín, không nối hai đầu. Làm mượt chuyển rộng chỉ trên hình hiển thị. Chọn chặng 2 phải làm nổi cả hai mép từ 3.000 đến 6.000 m và chuyển rộng tại 3.400 m. Điều hướng tới tuyến hoặc chặng, có thể chọn điểm trên tim ở fromM. Không thêm điểm tiếp cận. Giữ nguyên lý trình và phiên bản từ API.

## Prompt gửi Codex Mobile

> Đọc AGENTS.md của repo Mobile và 00-DOC-TRUOC-MOBILE-R4.md trong gói này. Đối chiếu cả ba file đi kèm với mã hiện tại. Cập nhật quy tắc Mobile trong AGENTS.md, giữ nguyên các hướng dẫn khác. Lập danh sách thay đổi theo từng nhóm trong MOBILE-R4-CHECKLIST.yaml. Viết test tái hiện trước khi sửa. Ưu tiên M06, khóa ảnh trước, khôi phục M07/M08, FIELD, rồi Drone và Reporter. Làm phần có thể triển khai ngay. Cô lập phần cần BE bằng mock trong môi trường kiểm thử. Không đưa giả định về API mới vào request thật hoặc tự bật B6. Đo riêng upload ảnh và MP4. Chạy typecheck, test liên quan và báo kết quả theo từng nhóm, tách test mô phỏng, Android thật và phần còn chờ BE. Không sửa BE hoặc dữ liệu dùng chung.

**Kết quả gửi lại trưởng nhóm** — Ghi nhánh, commit, thay đổi chưa commit có liên quan, tệp đã sửa, ca đạt và ca còn vướng theo operationId. Với lỗi API ghi bản build, thời điểm, mã HTTP, mã lỗi và mã tương quan đã lọc. Với upload ghi số byte, phần truyền lại và thời gian từng pha. Không gửi token, URL ký, GPS thật hoặc ảnh hiện trường vào báo cáo lỗi.
