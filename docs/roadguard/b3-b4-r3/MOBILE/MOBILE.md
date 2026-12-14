# Mobile · B3 và B4 | RoadGuard · 14/12/2026

**Chưa gửi cho team.** B3 đã có mã cục bộ trên nhánh anh. B4 có mã BE cục bộ. Dùng gói R3 để dựng màn hình và mock trong khi chờ bản tích hợp. Chưa xác nhận server hỗ trợ B4 hay ứng dụng đã tích hợp. Trong gói Mobile, đọc file này trước, sau đó đọc API-INDEX.md, openapi.yaml, ui-flow.yaml và test-cases.json. Các ví dụ cũ trái với quy tắc bên dưới chỉ dùng làm dữ liệu lịch sử.

## Giao cho Codex Mobile

> Đọc AGENTS.md hiện có. Giữ nguyên quy tắc của dự án, thêm hoặc cập nhật một khối RoadGuard B3/B4 ở file gốc, dẫn tới hướng dẫn này và hợp đồng trong gói. So trạng thái git trước khi sửa. Giữ riêng bộ gọi API Reporter và Crew, dùng Bearer theo phiên. Kiểm tra operationId, quyền, mẫu lỗi và dữ liệu lưu offline. Dùng mock cho phần chưa bật. Không tự bổ sung thuộc tính vào request, không gửi hàng đợi thật sang server thử. Báo những chỗ còn lệch mã nguồn sau khi đối chiếu.

## Crew · B3 phải cập nhật dù chưa mở B4

| Màn hình gợi ý | Khi nào gọi | Hành vi |
|---|---|---|
| tasks, task | M01 → M02 → M03 online, M04 nếu A được từ chối | Tất cả nhiệm vụ phải nhận online. B được chuyển chỉ có Nhận. Không xếp lệnh nhận vào hàng đợi offline. |
| bundle | M05 sau khi M03 thành công, M06 cho ảnh được phép | Lưu assignmentId, deviceId, snapshotId, policy.revisionId, timeAnchorId, round, ETag, tuyến, từng điểm và cửa sổ Fast Track. Chỉ báo sẵn sàng offline sau khi tải đủ. Revision lúc giao giữ nguyên kể cả khi PM phát hành bản mới. Bỏ giới hạn 24 giờ cũ. |
| field, measure | Chọn mục tiêu M05 trước khi đo | FIELD gửi đúng verificationTargetId bằng pointId được giao. Không cho Crew tìm Case, chọn Reporter hay ghép theo GPS. Ghi phát hiện khác trong tuyến bằng localDefectId riêng, trở về điểm đang làm. |
| before, after | Chụp trực tiếp, lưu bền trước khi rời màn | Đếm riêng theo lỗi/điểm, lần giao, vòng và giai đoạn. Khảo sát, đo, xác minh dùng **3–5 ảnh**. Fast Track và NORMAL dùng **3–5 trước + 3–5 sau**, tối đa 10. Có thể dùng lại bộ trước vừa đo cùng lần đi. Không đếm trùng ảnh, không lấy bộ cũ của người khác. |
| queue, media | Có mạng lại, nguồn đã ký v3 → M31 → M30 → M26–M29 | Đồng bộ nguồn bằng POST /api/v1/projects/{projectId}/offline/sync, lưu receipt. Chỉ tiếp tục với durableAcknowledgment và COMMITTED/REPLAYED. Dùng M31 lấy admissionId cho từng ảnh, M30 mở upload, M26 cấp URL, PUT từng phần, M27 trả 202, M28/M29 kiểm trạng thái. Không dùng M25 cho CrewTask mới kể cả khi có mạng. |
| finish | Sau khi tệp VERIFIED, M07 → M08 → M09 | Đọc biên nhận từng dòng dù HTTP 200. Mất phản hồi thì tra M08 hoặc gửi nguyên batch cũ. Với file_not_ready thử lại dòng RETRY trong batch mới, giữ clientResultId và nội dung. M09 cho khảo sát/đo/FIELD đủ dòng, SURVEY có thể 0. M10 và vòng nghiệm thu NORMAL đầy đủ thuộc B5. |

**Sửa nhanh tại chỗ.** Khi kết quả đo đạt chính sách, mở bộ ảnh trước sửa của đúng lỗi. Chỉ bật “Bắt đầu sửa” khi có 3–5 ảnh khác nhau đã ký, từng ảnh có GPS hợp lệ với sai số ≤60 m. Tận dụng bộ vừa đo cùng nhiệm vụ và vòng. Ví dụ đã có 3 ảnh hợp lệ thì Crew có thể sửa ngay, xong chỉ chụp thêm 3–5 ảnh sau. Ảnh PM gửi xuống chỉ để đối chiếu. Ảnh sau Fast Track có giờ ký nhưng không gửi GPS. Không áp dụng quy tắc này cho ảnh sau NORMAL.

Nếu ảnh trước đã thuộc dòng OBSERVATION riêng, đồng bộ dòng đo thành công trước khi gửi FAST_TRACK. Giữ fileId và captureOriginId gốc. BE chỉ tra lại khi tìm thấy đúng một OBSERVATION cùng lỗi (localDefectId hoặc defectId) trong cùng nhiệm vụ và vòng. Nếu mất mạng, giữ cả hai dòng trên máy và gửi theo thứ tự khi có mạng lại. Không đợi mạng mới thi công.

**Camera.** Hiển thị 0/5 đến 5/5. Dưới 3 ảnh chưa cho chốt. Đủ 5 thì khóa thêm và cho thay ảnh mờ trước khi chốt. Lưu lựa chọn khi thoát app. Không bổ sung sau khi chốt. M05 hiện có các trường Min và chưa gửi Max, dùng quy tắc 5 cho từng bộ trong client. M07 trả photo_set_incomplete cho dòng thiếu, vượt hoặc trùng ảnh. Không tự cắt 6 ảnh đã ký xuống 5, không làm mất dòng hợp lệ khác. Ảnh không rõ sau chốt xử lý bằng xác minh mới theo quyết định PM.

**Giờ và GPS.** Với Fast Track, performedAt bằng capturedAt lớn nhất trong bộ trước đã chọn, finishedAt bằng capturedAt lớn nhất trong bộ sau. Thời gian có múi giờ từ ảnh đã ký. Ảnh sau sớm nhất không được trước mốc bắt đầu. Bắt đầu phải sớm hơn hạn nhiệm vụ, bảo hành đoạn và hiệu lực chính sách đã ghim. Nếu đã bắt đầu hợp lệ thì được hoàn thành và gửi trễ. Dữ liệu hợp lệ nộp trễ vẫn giữ, hiển thị trễ cho người duyệt. Không dùng giờ upload. Fast Track yêu cầu GPS trước sửa. Với NORMAL, luôn gắn ảnh sau bằng defectId, ≤60 m nhận, >60 đến 120 m cảnh báo PM, >120 m cho chụp nháp nhưng không cho nộp. Không dùng quy tắc 120 m cho điều phối Reporter.

**Nguồn v3.** Mỗi CREW_TASK_CAPTURE có đúng một ảnh. Giữ byte gốc, SHA-256, capturedAt, captureOriginId, originId, clientResultId, giai đoạn và định danh lần nhận. operation.schemaVersion=3, manifest.schemaVersion=1, effectId=originId, dependencies rỗng, taskVersion từ ETag bỏ dấu nháy. Fixture crew-task-capture-v3.json chưa ký, dùng để so byte và mã băm. Thử chữ ký P-256 riêng bằng thiết bị đã đăng ký. Chưa xác minh app ký tương thích. Không tự đổi protocol v1/v2 hay thêm timeObservation vào v3.

## Reporter · B4

1. **capture → reportUpload.** Chụp mới tại đường, đọc tọa độ và accuracyMeters từ 0 đến 60 m. Thiếu hoặc kém hơn thì hướng dẫn lấy lại GPS, giữ bản nháp. Ngưỡng 3–5 ảnh chỉ áp dụng cho Crew. M20 tạo phiên Reporter → M21 lấy URL → PUT byte → M22 kèm If-Match từ M20/M23. 202 đang xử lý. M23 theo dõi, M24 kiểm tệp VERIFIED đúng chủ. Không dùng M31 hay ID tệp Crew.
2. **reportForm.** M11 gửi description và evidence đúng schema. Lưu id, version và Idempotency-Key của ý định gửi. Dùng GET danh sách báo cáo của chính mình để quay lại, sau đó M12 lấy chi tiết. Không đoán reportId từ caseId.
3. **tracking.** M13 lấy supplementRequest, completed, total, items và complete. Hiện lý do và thông điệp công khai, mở lại R17. M12 lấy ETag mới, tải ảnh mới qua M20–M24 rồi M14 bổ sung vào cùng reportId bằng If-Match của M12. Tải lại M12/M13, giữ cả ảnh gốc lẫn ảnh bổ sung. Không tạo M11 lần nữa. Nếu 412, giữ nháp, tải lại và yêu cầu kiểm tra trước khi gửi ý định mới.
4. **Tiến độ.** Hiện từng publicRef và status do BE công bố. Không lấy số ảnh, số nguồn, số điểm khảo sát hoặc số dòng cùng Case làm mẫu số. Ví dụ R17 phản ánh D1 đã xong thì thấy 1/1. R18 phản ánh D2 chưa xong thì thấy 0/1. Không tự suy complete từ 0/0. Không hiển thị tên người báo khác, ID nội bộ, ảnh Crew, danh sách lỗi toàn dự án hoặc điểm chưa công bố. Không tự phát lại thông báo khi mở màn.

## Kiểm trước khi nối BE

- Chạy A08, A11, A33 và A43 trên hai tài khoản Reporter. Thử đổi tài khoản lúc đang xem chi tiết, xóa dữ liệu hiển thị thuộc phiên cũ. Không giả định 404 là danh sách rỗng.
- Thử 2/3/5/6 ảnh, 5 trước và 3 sau, thay ảnh lúc 5/5, bật chế độ máy bay, khởi động lại và gửi trễ. Đối chiếu 3 ảnh trước lúc 10:55, 10:57, 10:58, hạn 11:00, chốt sau 11:05, đồng bộ 11:20. BE phải thấy 10:58 và 11:05.
- A01 cũ về khóa phát hành đã được thay thế. V2 phát hành sau khi giao không đổi V1 của nhiệm vụ đang chạy. Chỉ báo đã tích hợp sau khi thử trên bản BE và ứng dụng xác định được phiên bản.

## Quy tắc Report một lỗi một điểm · TARGET_CONFIRMED

Một Report mới phản ánh một lỗi nghi ngờ. M11 tạo Report riêng, chưa xác nhận một Defect thực tế. R17 có thể gồm nhiều ảnh của cùng lỗi. **Thêm ảnh** giữ nguyên nháp. **Thêm lỗi phản ánh** tạo nháp độc lập, bộ ảnh và khóa gửi mới. Sau khi gửi thành công, BE trả mã R18 riêng. Không tự gộp theo GPS.

- Ảnh đầu là evidence[0] trong yêu cầu, bất kể giờ chụp hay thứ tự upload hoàn tất. Phải có CAPTURE, latitude, longitude và accuracyMeters từ 0 đến 60 m. Ảnh sau không cứu được ảnh đầu thiếu GPS. BE giữ ảnh phụ và giờ chụp nếu có, không lưu thêm vị trí của ảnh phụ. Chỉ gửi UNKNOWN và bỏ location cho ảnh phụ nếu không cần gửi GPS.
- W09 yêu cầu chụp lại trước điều phối. M14 giữ reportId, dùng ảnh mới, kiểm GPS ảnh đầu bộ phản hồi và ETag hiện tại. Giữ ảnh cũ để đối chiếu. W07 đánh giá lại bằng vị trí mới. Bổ sung thông thường không di chuyển điểm. Khi W08 đã giao điểm, M14 trả 409.
- Báo cáo cũ thiếu GPS hoặc có nhiều vị trí chụp không thể xác định vẫn xem được. Supervisor yêu cầu bổ sung trước điều phối. Dữ liệu cũ không tự tách, không tự ghi đè và không suy ra lỗi từ số ảnh.

### Xử lý kết quả gửi

| Phản hồi | Việc Mobile cần làm |
|---|---|
| M11 201 | Lưu id trả về theo nháp. Nếu mất phản hồi, gửi lại nguyên body, đúng thứ tự ảnh và cùng Idempotency-Key. |
| 400 validation_error | Giữ nháp. Nếu GPS ảnh đầu sai, chụp lại tại hiện trường. Không tự lấy vị trí ảnh sau hay vị trí lúc đồng bộ. |
| 409 idempotency_key_reused | Đối soát lần gửi cũ. Không tự sinh khóa và gửi lại, vì có thể tạo Report trùng. |
| 409 source_not_ready hoặc 412 concurrency_conflict | Kiểm trạng thái, phiên tệp. M14 đọc lại M12/M13 trước khi thử ý định mới. |
| M14 200 | Mở lại đúng Report. Làm mới chi tiết và tiến độ. Nếu 409 reference_scope_conflict thì dừng gửi và tải lại việc điều phối. |
