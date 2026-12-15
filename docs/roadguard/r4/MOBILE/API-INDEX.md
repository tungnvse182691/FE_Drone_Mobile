# Chỉ mục API MOBILE

Đọc thời điểm gọi và nhóm API. Xem luồng và điều kiện màn hình trong [ui-flow.yaml](ui-flow.yaml).

## API đọc trước khi vào luồng

`be_get_reports` dùng `GET /api/v1/reports` để tìm báo cáo của Reporter trước M12/M13 khi chưa có `reportId`. Dùng adapter hiện hữu, phân trang bằng `nextCursor` và lấy `items[].id` từ dòng người dùng chọn. Xem mục `prerequisiteReads` trong UI flow.

## Nhận việc và tải gói

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M01` | `GET /api/v1/me/crew-tasks` | Crew | Mở danh sách, kéo tải lại hoặc sau thông báo. Chỉ dùng taskId và projectId trả về. Không gộp công việc theo tên đường. | `R3_BASELINE` |
| `M02` | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}` | Crew | Hiện hành động do BE trả. Mất mạng chỉ xem bản lưu. A có ACCEPT và DECLINE, B chỉ ACCEPT. Nếu mất phản hồi lệnh nhận, đối chiếu đúng assignmentId tại đây. | `R3_BASELINE` |
| `M03` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/accept` | Crew | Chỉ khi đang online và người dùng bấm. Không lưu lệnh để tự nhận sau. Nếu đã nhận nhưng tải thiếu, gọi M05. 409 thì làm mới M02. NORMAL đã giao trong hạn vẫn tiếp tục sau khi bảo hành hết. Chưa có xác nhận cuối của Sup thì tuyến còn khóa. | `R3_BASELINE` |
| `M04` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/decline` | Crew | Chỉ A trước khi nhận. Không dùng thao tác này để hủy việc đang thực hiện. Từ chối không tiêu lượt đổi. | `R3_BASELINE` |
| `M05` | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle` | Crew | Chỉ sau M03. Tải kèm các tệp tham chiếu M06, kiểm đầy đủ trước khi báo sẵn sàng offline. NORMAL nhận approvedItems có defectId, method, checkIds. SURVEY cho phép danh sách rỗng. Khi có vòng làm lại, tải lại hạn và các dòng chưa đạt qua mạng, vẫn cùng phân công. Không nhận nhiệm vụ lần hai. Áp dụng photoRules theo từng lỗi. Dùng bộ trước đã chụp đúng lần đi khi chuyển từ đo sang sửa. validUntil mô tả hạn chuẩn bị, không khóa nộp muộn. Đọc roundDueAt, fastTrackWindows theo đoạn và normalContinuation riêng. Mỗi bộ ảnh Crew theo điểm/lỗi, lần giao và vòng có 3–5 ảnh. Đủ 5 dừng chụp thêm. Cho thay trước khi chốt. Không áp dụng Reporter hoặc Drone. Fast Track phải có 3–5 ảnh trước có GPS, dùng lại bộ vừa đo đúng lỗi cùng nhiệm vụ và vòng. Sau sửa chụp 3–5 ảnh không gửi GPS. Chưa có trường Max trong M05. | `BE_LOCAL_B5` |
| `M06` | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}` | Crew | Tải lúc chuẩn bị. Kiểm hash tệp thật và lưu theo nhiệm vụ trong vùng riêng. Link hết hạn lấy lại. Không lưu token vào log. | `R3_BASELINE` |

## Kết quả và đồng bộ

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M07` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/result-batches` | Crew | Sau khi ảnh đã xác minh. Đọc từng receipt kể cả HTTP 200. Khi đứt mạng gửi lại đúng batch cũ. Tách phần chưa xong ra batch mới sau khi đã biết kết quả. Đếm riêng từng lỗi, từng giai đoạn. Lỗi đã chốt chỉ thử lại đúng tệp. Nộp dữ liệu muộn vẫn cấp biên nhận. Biên nhận từng dòng không mở tuyến. Mỗi before/after độc lập 3–5 ảnh khác nhau nếu giai đoạn đó bắt buộc. Không sửa bộ đã chốt. FT chỉ GPS trước, NORMAL kiểm từng ảnh sau. NORMAL đã giao trong hạn vẫn tiếp tục sau khi bảo hành hết. Chưa có xác nhận cuối của Sup thì tuyến còn khóa. Fast Track dùng max(capturedAt) trước cho performedAt, max(capturedAt) sau cho finishedAt, đều theo nguồn đã ký. | `BE_LOCAL_B5` |
| `M08` | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/progress` | Crew | Sau khi mất phản hồi, vào lại ứng dụng hoặc trước kết thúc. Không xóa ảnh cho đến khi đối chiếu receipt. Dùng danh sách rework để chỉ mở đúng lỗi phải sửa lại. Đọc nextRound và nextEndsAt khi có vòng mới. Không có danh sách yêu cầu tải thêm ảnh. Kiểm tra timing và routeReleased sau khi phục hồi mạng. Không dùng hết hạn hoặc biên nhận lẻ để mở tuyến. Tra theo assignmentId, round, batchId. Ghép clientResultId với resultId và localDefectId với defectId. Gửi lại y nguyên nếu chưa biết kết quả. | `BE_LOCAL_B5` |
| `M09` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/complete` | Crew | Chờ đồng bộ đầy đủ. SURVEY trống gửi [] và zeroFindings=true. FIELD phải có kết luận từng điểm, cả khi không có lỗi. Không dùng để đóng NORMAL. Chỉ mở tuyến khi máy chủ xác nhận kết thúc đủ chuyến. Quá hạn vẫn nộp, lateReason là tùy chọn. | `R3_BASELINE` |
| `M10` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/submit-normal` | Crew | Đọc M08 hiện hành. Đợi cả hai mảng pending rỗng. Nộp đúng requiredResultIds, không gồm dòng kế thừa hoặc Fast Track phát sinh. | `BE_LOCAL_B5` |

## Phản ánh Reporter

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M11` | `POST /api/v1/reports` | Reporter | Mỗi Report chỉ có một lỗi và một điểm GPS. Ảnh đầu tiên bắt buộc lấy GPS tại hiện trường với accuracy 0–60 m. Các ảnh sau là ảnh bổ sung. Bấm Thêm lỗi phản ánh để tạo Report mới cho lỗi khác. Không tự ghép hoặc tách theo GPS. Dùng thứ tự chụp đã chọn, không dùng thứ tự tải xong. Cùng khóa và payload trả 201 cùng id. Đổi thứ tự với khóa cũ trả 409 nếu hai payload đều hợp lệ. | `R3_BASELINE` |
| `M12` | `GET /api/v1/reports/{reportId}` | Reporter | Mở báo cáo của chính Reporter. BE trả UNASSIGNED hoặc ASSIGNED theo projectId của Case hiện hành. Dùng ETag của báo cáo cho M14. Trạng thái yêu cầu bổ sung và tiến độ từng lỗi lấy từ M13, không gán thêm giá trị cho routingStatus. | `R3_BASELINE` |
| `M13` | `GET /api/v1/me/reports/{reportId}/progress` | Reporter | Chỉ đọc báo cáo của chính mình. Nếu có supplementRequest gồm requestId, reasonCode, message thì mở M14. Không hiển thị ảnh hoặc dữ liệu nội bộ của người khác. | `R3_BASELINE` |
| `M14` | `POST /api/v1/reports/{reportId}/supplements` | Reporter | Trả lời W09 bằng ảnh đầu CAPTURE mới với accuracyMeters 0–60, không dùng lại file cũ. Giữ reportId, If-Match của M12. Bổ sung thông thường không đổi GPS. Sau khi đã điều phối có điểm thì BE trả 409. | `R3_BASELINE` |

## Chuyến bay và độ phủ

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M15` | `GET /api/v1/me/drone-missions` | Operator | Đọc mission của Operator. Giữ projectId và missionId cùng dòng khi mở M16. | `MOCK_ONLY_B6` |
| `M16` | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}` | Operator | Đọc snapshot Operator gồm route.centerline, route.sections, route.geometryVersion và legs. Chọn legId, làm nổi hai mép trong fromM–toM và dẫn tới tuyến/chặng. | `MOCK_ONLY_B6` |
| `M17` | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/response` | Operator | Nhận một lần. Từ chối dùng DECLINE, droneId=null và lý do. Chọn Drone theo danh sách đủ điều kiện hiện có. | `MOCK_ONLY_B6` |
| `M18` | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/legs/{legId}/clips` | Operator | Từ đúng thẻ chặng, dùng legId trong path và geometryVersion của snapshot. Sau khi upload và xác minh tệp, gửi videoFileId và ETag nhiệm vụ. Mỗi chặng có một clip hiện hành. | `MOCK_ONLY_B6` |
| `M19` | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/coverage` | Operator | Đọc sau 202, khi quay lại hoặc được yêu cầu bổ sung. Chỉ đưa chặng bị thiếu về M18. Hết khoảng thiếu mới báo đủ độ phủ. Không tự coi AI đã duyệt. | `MOCK_ONLY_B6` |
| `M32` | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/eligible-drones` | Operator | Nạp khi nhận chuyến, chọn từ danh sách rồi gửi M17. Không hiển thị vị trí tiếp cận. | `MOCK_ONLY_B6` |

## Tệp Reporter

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M20` | `POST /api/v1/reporter-evidence/uploads` | Reporter | Lưu id là uploadId, fileId tách riêng. Chia theo partSizeBytes do BE trả. Reporter không gửi projectId, purpose hoặc targetId. | `R3_BASELINE` |
| `M21` | `POST /api/v1/reporter-evidence/uploads/{uploadId}/part-urls` | Reporter | PUT từng phần bằng client lưu trữ riêng. Đọc ETag từng part, không gửi cookie hay token tới storage. Hết hạn xin URL mới cho đúng phần thiếu. | `R3_BASELINE` |
| `M22` | `POST /api/v1/reporter-evidence/uploads/{uploadId}/complete` | Reporter | Sắp partNumber tăng dần, dùng eTag thật từ storage. 202 mới tiếp nhận. Mất phản hồi đọc lại phiên, không khởi tạo upload mới. | `R3_BASELINE` |
| `M23` | `GET /api/v1/reporter-evidence/uploads/{uploadId}` | Reporter | Chờ VERIFIED, tạm dừng khi mất mạng. Khi lỗi cuối giữ tệp gốc và hiện lý do. Tải metadata theo fileId. | `R3_BASELINE` |
| `M24` | `GET /api/v1/reporter-evidence/files/{fileId}` | Reporter | So kích thước, checksum, MIME và id. Lấy version của file làm fileVersion. Chỉ ghép vào nghiệp vụ sau bước này. | `R3_BASELINE` |

## Tệp hiện trường và Drone

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M25` | `POST /api/v1/uploads` | Crew, Operator | Lưu id là uploadId, fileId tách riêng. Chia theo partSizeBytes do BE trả. Mẫu Crew dùng BEFORE cho nhiệm vụ mới. Operator dùng SURVEY_VIDEO hoặc TELEMETRY với đích của nhiệm vụ bay. Ràng buộc targetId mới cần BE hỗ trợ. Đích Crew mới là taskId theo hợp đồng đích. Với Drone dùng uploadTargetId M16. Không mặc định bộ kiểm quyền hiện tại đã hỗ trợ đích mới. Tệp tải thông thường không tự tạo quyền nộp bằng chứng Crew. Dùng M31 và M30 cho ảnh hiện trường theo điều kiện nguồn. | `R3_BASELINE` |
| `M26` | `POST /api/v1/uploads/{uploadId}/part-urls` | Crew, Operator | PUT từng phần bằng client lưu trữ riêng. Đọc ETag từng part, không gửi cookie hay token tới storage. Hết hạn xin URL mới cho đúng phần thiếu. | `R3_BASELINE` |
| `M27` | `POST /api/v1/uploads/{uploadId}/complete` | Crew, Operator | Sắp partNumber tăng dần, dùng eTag thật từ storage. 202 mới tiếp nhận. Mất phản hồi đọc lại phiên, không khởi tạo upload mới. | `R3_BASELINE` |
| `M28` | `GET /api/v1/uploads/{uploadId}` | Crew, Operator | Chờ VERIFIED, tạm dừng khi mất mạng. Khi lỗi cuối giữ tệp gốc và hiện lý do. Tải metadata theo fileId. | `R3_BASELINE` |
| `M29` | `GET /api/v1/files/{fileId}` | Crew, Operator | So kích thước, checksum, MIME và id. Lấy version của file làm fileVersion. Chỉ ghép vào nghiệp vụ sau bước này. | `R3_BASELINE` |

## Nguồn ảnh Crew

| ID | HTTP | Vai trò | Dùng khi | Trạng thái |
| --- | --- | --- | --- | --- |
| `M30` | `POST /api/v1/offline/uploads` | Crew | Chỉ khi đã có admission và captureOrigin hợp lệ theo luồng nguồn ký hiện hữu. Sau đó M26–M29. Không đổi người tạo gốc thành người tải. Không tự cấp admissionId. | `R3_BASELINE` |
| `M31` | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions` | Crew | Sau khi hàng đợi ký hiện có đã gửi POST /api/v1/projects/{projectId}/offline/sync và BE ghi nguồn hợp lệ. Tra bằng originId và captureOriginId. Nếu đã có admission tương ứng dùng thẳng M30. Không tự tạo chữ ký mới, không dùng manifest chuyển thiết bị thay nguồn trực tiếp. Mỗi ảnh có captureOriginId riêng. Kiểm đúng lần đi, dòng và giai đoạn. Chỉ tải lại cùng nội dung khi hàng chờ mất mạng. Cả khi có mạng, Crew dùng cùng luồng nguồn ký đã xác thực. Gắn từng ảnh với chuyến, vòng, giai đoạn và mã băm trước khi chốt. Không gắn GPS mới vào ảnh cũ. | `R3_BASELINE` |
| `be_post_projects_projectId_offline_sync` | `POST /api/v1/projects/{projectId}/offline/sync` | Crew | Dùng dịch vụ chữ ký hiện hữu. Chỉ gửi dữ liệu của lần phân công đã nhận online. Không tạo FIELD_ACCEPT. Đọc biên nhận nguồn trước M31. Tính tương thích nghiệp vụ mới cần BE xác nhận. | `R3_BASELINE` |
