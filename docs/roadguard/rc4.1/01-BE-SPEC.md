> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# BE · Đặc tả và kế hoạch triển khai RoadGuard RC4

**Chủ trì nghiệp vụ và thực hiện BE** · Trưởng nhóm phụ trách. Bản này là dự thảo giao việc, chưa thay đổi API, schema, quyền thực tế hoặc môi trường. Mục tiêu là để Web và Mobile làm việc độc lập với cùng dữ liệu thử, sau đó chuyển từng nhóm chức năng sang BE đã triển khai.

**Mốc đọc** · `anh@add85b31`, đối chiếu cây BE `origin/develop@355e70da`, AI FT95 `1d101f5b`, Web main `39f8ec87`, Mobile main `594e10e5`. Kiểm tra diff trước khi áp dụng lên nhánh khác. Các tên đường dẫn mới, trạng thái và mã lỗi bên dưới là **PROPOSED**. Các quyết định nghiệp vụ là **TARGET_CONFIRMED** theo [quyết định chung](00-READ-ME.md). Không coi commit nguồn là trạng thái production.

**Kiến trúc** · Dùng ASP.NET Core, EF và cơ chế xử lý nền, phân quyền, kiểm tra phiên bản, ghi lịch sử, lưu tệp và idempotency sẵn có. Giữ Controller → Service → Repository. Tận dụng controller và service đang có. Thêm tài nguyên con khi đầu vào hoặc phạm vi quyền thay đổi khiến API cũ không còn phù hợp. Giữ các hợp đồng có thể tái sử dụng. Xem [OpenAPI Web](WEB/openapi.yaml) và [OpenAPI Mobile](MOBILE/openapi.yaml) cho schema, mã trạng thái, header và ví dụ. W/M chỉ là operationId, không thêm vào payload.

**Cách đọc cho Codex BE** · Dùng Superpowers executing-plans nếu có để thực hiện từng lát cắt sau khi trưởng nhóm duyệt. Đọc đúng module, viết test cho kết quả mong đợi trước, kiểm tra test thất bại đúng lý do, triển khai tối thiểu rồi chạy lại. Ghi kết quả theo mã ca. Không thay file dùng chung khi chưa thống nhất người ghi. Huy điều phối DbContext, snapshot, migration, DI, hợp đồng chính thức và Postman tích hợp theo hướng dẫn repo. Không tự đẩy nhánh, chạy migration thật hoặc sửa dữ liệu chung.

## RC4 · Điều kiện cần giữ xuyên suốt

**NORMAL đã giao trong hạn bảo hành phải hoàn tất.** Lúc giao lần đầu, W28 kiểm từng đoạn và lưu căn cứ. Chỉ phê duyệt phương án chưa phải giao việc. Nếu đã hết bảo hành trước lần giao đầu thì không tạo việc, không chiếm tuyến. Với gói hợp lệ, không kiểm lại điều kiện cấp mới khi Crew nhận, tải gói, tiếp tục, nộp muộn, xác minh, làm lại hoặc khi hai cấp duyệt. Giữ nguyên phiên bản chính sách. Không tự gia hạn quyền sửa nhanh mới trên đoạn hết bảo hành.

| Mốc | Điều kiện và kết quả quan sát được |
|---|---|
| Giao | Một Crew, một gói, một khóa tuyến. Chỉ chuyển một lần khi chưa nhận, kể cả A đã từ chối. PM xác nhận liên hệ một lần. B chỉ có nút nhận. |
| Thực hiện | Nhận online, sau đó có thể offline. Thu nhận từng dòng dù trễ. M07 trả biên nhận riêng. M08 khôi phục bằng assignmentId, round, batchId, clientResultId và resultId. Giữ khóa sau khi nhận đủ các dòng riêng lẻ. |
| Nộp đủ | M09 đóng chuyến khảo sát, đo hoặc FIELD đủ điều kiện. M10 nộp NORMAL, chỉ mở quyền chấm cho PM. M10 không mở tuyến. |
| Trả D2 | W30 ghi lý do. Nếu cần, đặt hạn vòng mới một lần. Giữ D1 đã đạt. M08 → M05 → M07 → M10 dùng cùng phân công và vòng mới. Không sửa ảnh đã chốt, không tạo chuyến cạnh tranh. |
| Hoàn tất | W29 đọc lại. PM chấm đủ, Supervisor xác nhận W31 một lần. Lặp lại cùng lệnh không được nhả khóa của nhiệm vụ sau. Kiểm A18, A29, A34 và A41. |

**Hai tình huống dễ nhầm.** Trước thi công, Supervisor trả một dòng thì trả toàn bộ phiên bản phương án. Sau khi Crew nộp đủ, PM trả riêng dòng thi công chưa đạt. Fast Track xét từng lỗi và PM duyệt từng dòng ngay khi đồng bộ đủ. Supervisor chỉ đọc dòng đã được PM duyệt kể cả tuyến không có NORMAL. Nếu cần thi công lại, giữ nguyên mã lỗi, chuyển về kho NORMAL cho đợt sau.

**Ảnh mờ và truy nguồn.** Không thay bộ đã chốt. Đề xuất xác minh ở vòng mới trong cùng gói NORMAL. Khi chuyến đã đóng, PM mở FIELD khi tuyến rảnh. Với nguồn Reporter, dùng caseId + reportId + pointId. Với kết quả Crew độc lập, dùng sourceResultId + pointId. Không dựng báo cáo giả. Crew chỉ gửi verificationTargetId được cấp. Không dùng GPS để tự ghép. 

### Cách chia nhánh triển khai

1. Đối chiếu [danh mục hiện hành](REFERENCE/API-INDEX.md) với hai tệp đích. Giữ nguyên hợp đồng đã dùng nếu chưa có kế hoạch chuyển đổi. W18/M02 và W33/M16 dùng chung method/path. Trả đúng hình chiếu theo quyền máy chủ, không dùng mã W/M làm đầu vào. Không ghép hai YAML thành một bằng cách ghi đè path.
2. Triển khai chính sách, khóa và chuyển người trước. Dùng giao dịch kiểm đồng thời theo tuyến, theo nhiệm vụ và phiên bản phân công. Kiểm hai PM giao cùng tuyến, A nhận đồng thời PM chuyển và gửi lại yêu cầu sau timeout. Chỉ một bên thắng. Khi thử lại W31 kiểm đúng chủ khóa.
3. Triển khai nguồn và đối soát trước luồng duyệt. Nhật ký ký → M31 → M30 → M26–M29 → M07 → M08. Lưu cùng giao dịch ánh xạ mã máy, receipt, kết quả, hash payload và sự kiện. Mất phản hồi dùng lại khóa và nội dung. Không ghép theo vị trí mảng. Chỉ tạo batch mới cho dòng chưa xong khi đã rõ kết quả.
4. Chạy lần lượt A42, A45, A48, A10, A18 và A41 trước khi bật cho hai FE. Bổ sung A43–A44, A46–A47 và A49 cho các luồng độc lập. Chốt thay đổi wire trước khi codegen. Xác minh cả upload ký và tệp thực. Không coi 202 là đã xác minh.
5. Trả cho FE danh sách operationId đã bật, commit, base URL, thông tin dữ liệu thử, kết quả hai chiều, mã lỗi còn thiếu và cách quay lại bản trước. Kế hoạch không cấp phép thay đổi DB hay server.

## Quy tắc chốt ngày 14/12/2026

**Hết hạn khi chưa nộp** · PM và Supervisor thấy “Crew trễ hạn · Chưa nộp”. Giữ nguyên Crew và khóa tuyến. Không tự kết thúc, thu hồi, đổi người hoặc giao việc Crew khác trên cùng tuyến. Không tạo dữ liệu nộp thay Crew. Các tuyến khác hoạt động bình thường.

| Sự kiện | PM và Supervisor thấy gì | Được giao việc Crew mới cùng tuyến? |
|---|---|---|
| Quá hạn, máy chưa gửi hoặc chỉ có biên nhận từng dòng | Trễ hạn, chưa nộp đủ | Chưa |
| Crew nộp đủ khảo sát, đo hoặc xác minh, máy chủ xác nhận kết thúc | Đã nộp, kèm dấu trễ nếu qua hạn | Có, kể cả khảo sát hợp lệ có 0 lỗi |
| Crew nộp đủ gói NORMAL | Đã nộp, PM được duyệt từng lỗi | Chưa |
| PM trả một lỗi NORMAL | Làm lại đúng lỗi đó với cùng Crew, giữ các dòng đạt | Chưa |
| PM duyệt hết, chờ Supervisor | Chờ xác nhận hoàn tất | Chưa |
| Supervisor xác nhận hoàn tất NORMAL | Đã hoàn tất, giữ lịch sử trễ từng vòng | Có |

**Nộp sau hạn** · Vẫn lưu dữ liệu hợp lệ và tiếp tục quy trình duyệt. Quá hạn không bắt Crew xin gia hạn để nộp. Lịch sử có hạn của vòng, thời điểm thực hiện, thời điểm nhận và lý do nếu có. Không bắt nhập lý do, không có bước duyệt trễ. Giao diện phân biệt “đã nộp trễ” với “thi công trễ”. Chưa xác minh được lúc làm thì không quy kết Crew thi công trễ. Lỗi sai người, sai nguồn, thiếu ảnh hoặc GPS không đạt vẫn xử lý theo quy tắc riêng.

**Làm lại khi quá hạn** · PM trả đúng lỗi NORMAL kèm lý do và đặt hạn cho vòng mới. Giữ gói, Crew, chính sách, lịch sử và khóa tuyến. Crew tải vòng mới online. Nếu chưa ai nhận việc thì PM có thể chỉnh hạn cùng nhiệm vụ mà không tăng lượt chuyển. Gia hạn không tự kéo dài bảo hành.

| Hồ sơ Crew | Số ảnh tối thiểu cho mỗi lỗi | Cách tính |
|---|---|---|
| Khảo sát hoặc đo | 3 ảnh hiện trường | Từng lỗi giữ một điểm gốc và nhiều ảnh. Không cộng gộp giữa lỗi |
| Sửa Fast Track hoặc NORMAL | 3 ảnh trước và 3 ảnh sau | Dùng lại bộ trước vừa chụp cùng lỗi, cùng lần đi, trước thi công. Đo rồi sửa ngay cần tối thiểu 6 ảnh khác nhau |
| Quay lại ở chuyến hoặc lần sửa khác | 3 trước mới và 3 sau mới nếu thi công | Ảnh cũ chỉ để tham chiếu. Không dùng ảnh sau làm ảnh trước |
| Khảo sát không có phát hiện | Không bắt ảnh cho lỗi không tồn tại | Điểm xác minh được giao vẫn phải có kết quả theo từng điểm |

Cho chụp nhiều hơn mức tối thiểu. Kiểm rõ ảnh tại chỗ trước khi chốt. Sau khi chốt không cho nộp thêm hoặc thay ảnh của Crew. Đồng bộ lại đúng ảnh đã chụp offline vẫn được. Quy tắc này không thay đổi quyền bổ sung báo cáo của Reporter hoặc nộp bù chặng của Drone Operator.

**Phân biệt** · Nghiệp vụ ở trên là yêu cầu đích. Tên trường, mã lỗi, luồng xác minh lại và thao tác API mới dưới đây là đề xuất triển khai. Giữ mức nghiêm trọng riêng cho từng lỗi để PM lọc và ưu tiên. PM đánh giá khi xác nhận hoặc hậu kiểm. Crew và Reporter không nhập. Không dùng mức nghiêm trọng thay trạng thái tiến độ hay kết quả kiểm tra Fast Track.

## BE · Điều kiện ghi dữ liệu, khóa tuyến và kiểm thử hồi quy

**B1–B2 · Khóa và thời gian.** Gắn khóa theo routeId từ lúc giao. Ghi biên nhận, trạng thái nộp, lịch sử và quyết định trả tuyến trong cùng giao dịch. Kiểm tra lại chủ khóa theo taskId khi trả. Lệnh lặp không được nhả nhầm khóa của chuyến tiếp theo. Xử lý hai yêu cầu giao đồng thời và cuộc đua giữa nhận và chuyển bằng cùng điều kiện phiên bản. Đếm lần chuyển theo toàn bộ lịch sử. Không cho nhận bằng FIELD_ACCEPT offline hoặc qua đường đổi phân công cũ sau khi đã nhận.

- W17/W18 trả cả cho Sup theo phạm vi chỉ đọc. Khi chưa có lần nộp cuối hợp lệ, overdue = giờ BE > hạn vòng và chưa nộp. Không đổi trạng thái nghiệp vụ thành kết thúc theo đồng hồ. Không dùng TTL xóa khóa tuyến.
- M07 ghi từng dòng, không trả tuyến. M09 chỉ trả tuyến sau khi đủ điểm và tệp của chuyến, kể cả chuyến khảo sát 0 lỗi. M10 giữ tuyến và mở duyệt gói khi đủ. W31 chốt đúng một lần. Lưu thời điểm nhận lần đầu thành công của từng lệnh. Không lấy biên nhận M07 làm giờ nộp M09/M10.
- timing.dueAt là hạn vòng. finishedAt là giờ hoàn thành do thiết bị ghi, kiểm theo mốc thời gian đã cấp. receivedAt do BE ghi. syncLate là receivedAt > dueAt. workLate là finishedAt > dueAt khi đủ căn cứ, nếu không thì null. Bằng hạn là đúng hạn. lateReason có thể null. Tách nhật ký dòng khỏi nhật ký nộp cả gói. Giữ số liệu cũ khi PM đặt hạn vòng mới. Thử lại dùng biên nhận cũ, không đếm trễ hai lần.
- Rà FastTrackOfflineAuthority.cs:18, RepairPolicyAndAuthorization.cs:172,189,202, RepairWorkflowRepository.Execution.cs:119–153 và FieldDiscoveryRepository.Submissions.cs:231–241. Bỏ trần 24 giờ và đường từ chối tiếp nhận chỉ vì quá hạn hoặc đồng bộ sau 72 giờ. Link tệp hết hạn thì cấp lại đúng tệp và quyền. Quyền bắt đầu Fast Track mới vẫn theo cửa sổ chính sách, bảo hành và nhiệm vụ. Không tự duyệt khi nhận muộn.

**B3 · Ảnh.** Trong UploadPersistenceService.FieldAdmission.cs:23–29 kiểm quyền AFTER của Fast Track trong chuyến khảo sát hoặc đo. Xác minh nguồn tại OfflineWorkflowEngine.cs:74–115 và nguồn tải tại M31. Với từng kết quả, đối chiếu thiết bị, phân công, lỗi, lần đi, vòng, giai đoạn, mã chụp và checksum. Không tính lặp cùng tệp, cùng nguồn hoặc cùng nội dung. Lỗi chưa đủ bộ trả photo_set_incomplete. Thêm ảnh sau chốt trả photo_set_locked. Thử lại đúng bộ đã ký được trả cùng biên nhận. Với yêu cầu nhiều dòng, trả lỗi theo dòng và giữ các dòng hợp lệ. Không đổi quyền M14 của Reporter.

**B4 · Nguồn và mức độ.** Giữ khóa nguồn cũ, thêm quan hệ theo điểm để R17 có thể liên hệ D1 và D2. Đọc Huy01IntegrationConfiguration.cs:231,243–251, ReporterRepairProgress.cs:15–57 và CaseWorkflowRepository.cs:158–192,249–278. Cho FIELD nhận điểm trước khi có defectId. SURVEY bắt đầu không cần lỗi. Xem FieldInspectionTask.cs:142–159 và FieldInspectionTaskConfiguration.cs:33. Phân quyền ảnh đúng nguồn FIELD hoặc DRONE. Khi PM tách hoặc xác nhận mới, lưu loại và mức, không dùng UNKNOWN làm LOW. W16 đếm mã thực tế, M13 chỉ hiện tiến độ thuộc báo cáo đó.

**B5 · NORMAL.** Thống nhất một phân công cấp gói và nhiều dòng, giữ lịch sử vòng. W30 trả đúng dòng có lý do và hạn vòng mới khi cần làm lại sau hạn. Khi chỉ ảnh mờ, đề xuất VERIFY_AGAIN với mã nguồn và điểm gốc, cùng Crew kiểm tra hiện trạng trong gói đang khóa. M05 trả verificationTargets của vòng, M07 ghi VERIFICATION, M10 nộp vòng sau khi đủ điểm, W29/W30 kết luận. Không phát sinh chuyến song song. Với chuyến đã đóng, W23 trả VERIFICATION_REQUIRED, W19 tạo FIELD khi tuyến rảnh. Không kết luận thi công kém chỉ vì ảnh mờ. Khi đã giao trong hạn, giữ gói qua ngày hết bảo hành đến W31.

**B6 · Kiểm thử.** Chạy A17–A35 cùng A01–A16. Bổ sung tình huống hai lần gửi lệnh đồng thời, tệp lỗi hash, nhiều đường nộp cũ, PM và Sup xem đúng phạm vi. Dùng cùng nghĩa true = đạt cho từng checkId. Với StopConditions, chuyển đổi rõ chiều và thử đảo từng cờ. Thiếu điều kiện không được cấp quyền. Không nhận thể tích do người dùng tự nhập, BE tính lại từ ba số đo.

## Quy ước giao tiếp dùng chung

**RG-1214-RC4 · PROPOSED** · Mẫu để phát triển song song. Gốc API đã chốt là `/api/v1` theo tài nguyên. Route mới và dữ liệu mẫu là thiết kế đích. Trong YAML, x-baseline-operationId chỉ xác nhận tìm thấy phương thức và đường dẫn trong controller. Không dùng cờ này để tự chuyển sang gọi thật. Các mục ghi “Hiện có” đối chiếu mã nguồn tĩnh tại BE `355e70da`. Ví dụ JSON là dữ liệu mô phỏng độc lập theo từng thao tác. Không nối tuần tự tất cả ví dụ như một phiên thực. Khi test thật lấy mã, ETag, phiên bản, chữ ký, thời gian và quyền từ kết quả bước trước.

- URL trong tài liệu tính từ origin. Nếu client đã có baseURL kết thúc bằng `/api/v1` thì chỉ truyền phần còn lại. Không gắn hai lần prefix. GET không có body. JSON UTF-8 camelCase, ID dạng UUID, mốc giờ ISO 8601 UTC có Z, hiển thị theo giờ Việt Nam. Mảng trống dùng `[]`. Các trường trong mẫu bắt buộc trừ các biến thể nêu rõ. Giá trị null là chưa có hoặc không áp dụng. Không gửi trường giao diện vào DTO. Không suy diễn body cho endpoint cũ từ endpoint đề xuất.
- Lệnh ghi mới dùng `Content-Type: application/json` và `Idempotency-Key` là UUID ổn định của một ý định. Mất phản hồi thì đọc lại hoặc thử cùng khóa, cùng body. Sửa nội dung tạo ý định mới. Dùng cùng khóa khác body trả 409. Lệnh cập nhật có chỉ dẫn If-Match gửi nguyên ETag mạnh với dấu nháy kép, ví dụ `"AAAAAAAAAAE="`. Với dòng trong danh sách dùng version của đúng dòng bọc nháy đúng một lần. Thiếu điều kiện trả 428, bản cũ 412. Không tự ghi đè.
- DTO mới trả trực tiếp, không bọc data. GET danh sách nhận `limit` từ 1 đến 100, mặc định 50, và `cursor` opaque. Đọc tới nextCursor=null. Đổi lọc thì xóa cursor. Lỗi dạng `application/problem+json`, ví dụ `{"status":409,"code":"route_busy","correlationId":"demo","heldByTaskId":"70000000-0000-4000-8000-000000000003"}`. Tách lỗi theo code. 401 phục hồi phiên bằng cơ chế hiện tại, 403 dừng, 404 đọc lại quyền và đối tượng, 412 tải lại, 422 sửa dữ liệu. Mất mạng, 429 hay 5xx giữ nháp và thử lại có giới hạn theo Retry-After nếu có. Không tự chạy lại thao tác nhận hoặc quyết định nghiệp vụ với khóa mới.
- Chỉ dùng chức năng mới ở môi trường đã công bố hỗ trợ đúng RC. Khi API mới trả 404, tắt thao tác bị thiếu và lưu bằng chứng. Không rơi về duyệt từng item, nhận offline hoặc lấy policy mới nhất để thay bản cũ. Khi đổi database, tách dữ liệu của đợt cũ. Không tự gửi lại hàng đợi bằng tài khoản hoặc mã việc mới.
- **Khi phát triển** tra operationId trong OpenAPI từng nền tảng. Đọc responses, headers và content.application/json.examples. Dùng [49 ca kiểm](05-ACCEPTANCE.json) để phối hợp. Ví dụ chỉ dùng cho kiểm thử cách ly. Không gửi khóa mẫu hoặc dữ liệu demo tới máy chủ.

### Quy tắc dữ liệu bắt buộc

1. Một dự án có một chính sách hiện hành cho **việc mới**, mỗi phiên bản chứa đúng sáu mã khác nhau. Ba loại có thể xét là POTHOLE, LONGITUDINAL_CRACK và TRANSVERSE_CRACK. Hai loại ALLIGATOR_CRACK, OBLIQUE_CRACK chuyển PM đánh giá. REPAIR_PATCH chỉ quan sát và xác minh hư hỏng thật. Danh mục cố định, Supervisor chỉ đọc. Nháp thiếu dữ liệu không thay V1 đã phát hành.
2. Mọi việc Crew phải có bản hợp lệ trước tạo và giao. Gắn revisionId khi giao lần đầu. Chuyển Crew, nhận sau 09:00, phát hiện mới, nộp trễ và làm lại trong cùng việc vẫn dùng V1 đã gắn lúc 07:00. Revision mới chỉ được phát hành sau khi không còn task Crew nào có thể dùng revision hiện hành, kể cả chờ đồng bộ. Khi đã phát hành, revision đó chỉ dùng cho giao mới. Mốc cấp quyền bắt đầu Fast Track mới là mốc sớm nhất của việc, chính sách nếu có hạn và bảo hành đúng đoạn. Không có trần 24 giờ. Nộp muộn vẫn nhận và ghi lịch sử. Mốc giao việc phục vụ theo dõi trễ. Không tự gia hạn quyền sửa theo chính sách hoặc bảo hành.
3. Ổ gà nhỏ phải đạt **đồng thời** dài, rộng, sâu, thể tích và toàn bộ checklist. Đề xuất so ≤ với từng ngưỡng PM đặt, số đo mm nguyên dương, dài là cạnh lớn hơn, không tự đảo số sau khi xác nhận. Thể tích quy ước khối hộp `V = dài × rộng × sâu / 1.000.000.000` m³. Gửi volumeM3 dạng chuỗi 9 chữ số thập phân. Dùng số nguyên mm³ hoặc decimal trước khi so, không dùng số làm tròn giao diện. Nếu thiếu, âm, 0, sai đơn vị, chưa kiểm hoặc dữ liệu không khớp thì không mở sửa nhanh. Chỉ tính m³ cho công thức phù hợp. Bộ số 500 × 300 × 40 và 0,006 m³ là **dữ liệu giả lập kiểm thử**, không phải giới hạn được duyệt cho công trường.
4. Đề xuất checklist mô phỏng cho ổ gà gồm LOCALIZED (hư hỏng cục bộ), BASE_SOUND (đã xác minh nền phù hợp), NO_JOINT_DAMAGE (không ảnh hưởng khe), SAFE (đủ điều kiện an toàn), METHOD_READY (có phương án được phép). Với nứt dùng lengthM và maxOpeningMm dạng chuỗi thập phân, kiểm SINGLE, NO_SPALL, NO_STEP, STABLE, TREATMENT_NEEDED, SAFE. Chỉ thử nghiệm độ mở lớn hơn 0 và dưới 3 mm. Không dùng ngưỡng hoặc phương án giả để thi công. Mỗi checkId phải có giá trị true. false, null hay thiếu là chưa đạt. Danh sách do phiên bản quy định. Đánh giá từng lỗi, tổng khối lượng chỉ để PM theo dõi.
5. GPS điểm gốc cần accuracyMeters hợp lệ tối đa 60 m. Điểm Reporter và lỗi Crew mới phải nằm trong hai mặt cắt đầu cuối và cách tim tuyến tối đa 60 m. Tọa độ đối tượng dùng latitude, longitude, polyline dùng [kinh độ, vĩ độ]. Khoảng cách trực tiếp đến lỗi khác chỉ gợi ý kiểm tra. Phát hiện mới khác vị trí trên 60 m sau đo lại, vẫn trong tuyến thì tạo mã riêng. Không ghép bằng GPS. Ảnh sau NORMAL giữ defectId và lần sửa, đến 60 m nộp, trên 60 đến hết 120 m cảnh báo vẫn nộp, trên 120 m chỉ lưu nháp. Fast Track chỉ yêu cầu GPS trước sửa.
6. Một tuyến giữ tối đa một nhiệm vụ Crew từ giao đầu. Khảo sát, xác minh, đo và NORMAL xếp lần lượt. Lúc A chờ nhận hoặc từ chối, PM có một lượt chuyển qua một popup. Đã nhận thì không chuyển. Chỉ nhận online. Khảo sát và Fast Track duyệt từng dòng đủ hồ sơ ngay. NORMAL duyệt nguyên phiên bản kế hoạch trước thi công, giao toàn gói, PM duyệt từng lỗi sau khi đã nộp đủ. Chỉ Sup xác nhận cuối mới mở tuyến. PM chuyển Fast Track không đạt sang NORMAL cùng lỗi. Supervisor chỉ xem phần Fast Track.
## Hợp đồng theo từng kết quả

| kind | Dữ liệu phải có ngoài clientResultId | Hệ quả |
|---|---|---|
| OBSERVATION | code, point, before[], measurements nếu đã đo, note, outcome=OBSERVED. Cấp đúng một trong defectId hoặc localDefectId | Một điểm gốc, nhiều ảnh. Chưa tự xác nhận lỗi mới. PM có thể duyệt sau đồng bộ |
| VERIFICATION | verificationTargetId lấy từ pointId trong bundle, outcome=CONFIRMED, NO_DEFECT hoặc INSUFFICIENT, note, before[] và định danh lỗi khi có | BE tự tìm nguồn Case/Report hoặc kết quả Crew từ mục tiêu đã giao. Không cho Crew nhập liên kết thủ công |
| FAST_TRACK | Một trong hai mã lỗi, code, point, measurements, before[].capture, after[].capturedAt, performedAt, finishedAt. Kèm verificationTargetId nếu có | Tạo đúng một kết quả sửa đã thực hiện, không sinh lệnh chờ sửa. Lỗi mới được BE ánh xạ sang defectId. Ảnh sau không yêu cầu GPS |
| NORMAL | defectId có trong approvedItems, round, performedAt, finishedAt, before[], after[].capture | Chỉ thay đổi tiến độ dòng. Mỗi ảnh sau phải qua kiểm tra GPS. Dòng phát sinh Fast Track độc lập không tự thêm vào kế hoạch |

Dùng cùng định danh clientResultId cho một kết quả khi gửi lại, server cấp resultId riêng. POST result-batches gồm assignmentId, snapshotId, deviceId, revisionId, timeAnchorId, batchId và entries. Không dùng thời gian tải làm thời gian đo. Hàng chờ có thứ tự lưu tại máy → xác minh nguồn và tải file → gửi dòng → ghi biên nhận → hoàn thành chuyến hoặc nộp toàn gói. Khi cùng thiết bị mất phản hồi dùng M08. Trạng thái biên nhận ACCEPTED là đã ghi, chưa đồng nghĩa PM duyệt. RETRY chỉ gửi lại phần tạm lỗi. REJECTED dừng tự gửi và hiển thị code. Nếu sai phân công thì chặn toàn batch trước khi ghi. Nếu chỉ một ảnh thiếu, các dòng hợp lệ vẫn được ghi.

Các ca A06–A10 và A13 dùng đúng biến thể của body. Lỗi mới dùng localDefectId cho đến lúc BE trả ánh xạ bền. Với FIELD, BE đưa target vào bundle theo đúng pointId của nguồn rồi kiểm nhiệm vụ khi đồng bộ. Không suy ra điểm từ GPS gần nhất. Đối với NORMAL, assignmentId là của cả gói. Bản được trả về thi công lại giữ taskId, tăng round, cấp lần thực hiện mới và cho thấy lý do cùng bằng chứng cũ. Ảnh đã chốt chỉ được thử lại đúng nội dung. Không mở yêu cầu bổ sung ảnh Crew.

## 1. Chốt ranh giới hiện trạng và thiết kế

| Luồng | CURRENT_VERIFIED qua đọc mã ở 355e70da | Đích đề xuất và rủi ro cần chặn |
|---|---|---|
| Danh mục | DefectTypeAdministrationController có POST và PUT. DefectTypeAdminService.WriteAsync cho Supervisor ghi. GET DefectTypesController dành PM | W01 chỉ đọc. Loại khả năng ghi cả từ client cũ. Không thay dữ liệu lịch sử, còn giữ sáu mapping riêng |
| Chính sách | RepairPoliciesController dùng /projects/{projectId}/repair-policies/drafts, publish, revisions. RepairPolicyDefinitionInput và mô hình gắn từng loại | W02–W06 là một bản dự án chứa sáu dòng. Duy nhất một con trỏ dùng cho lần giao mới. Không sửa đè bản đã giao |
| Giao việc | FieldInspectionWorkflowController có accept, reject, assign, reassign và location-impact-decisions. Một luồng đổi khác nằm tại Handover | W17–W21, M01–M05. Dùng cùng hàm kiểm quyền cho mọi lối vào. Chặn tái giao sau từ chối nhằm đặt lại bộ đếm, chặn nhận hàng đợi cũ và nhập hộ |
| Quan sát và kết quả | FieldDiscoveryController có observations, submissions, decisions. OfflineWorkflowController có sync, import và starts/reconcile | M07–M10 không được bỏ qua nguồn gốc, sự kiện ký và hiệu lực. Đối chiếu luôn đường cũ, late claim, chuyển thiết bị và nền |
| NORMAL | RepairPackagesController có items/{itemId}/approve, assign, final-confirmation. RepairExecutionController xử lý attempts theo dòng | W24–W31 kiểm cấp gói và bản. Chặn gọi trực tiếp lệnh lẻ cho gói mới. Vẫn dùng mã attempt để lưu từng lần sửa |
| Reporter | ReportsController.Create và Supplement dùng CreateReporterReportRequestDto, từ chối thành viên lạ. CaseRoutingController, CasesController có routing-decisions và conclusions | Dùng lại M11, M12, M14. M13 chỉ chiếu tiến độ được công bố. W07–W11 liên kết Case, điểm, bằng chứng và kết luận qua nguồn |
| Drone | SurveyV2Controller đã có survey-tasks, datasets và supplements. ProcessingV2Controller tách tiến trình xử lý | M15–M19 và W32–W34 thêm chặng và phiên bản. Tái sử dụng luồng tệp. Không tự coi task mới là target upload hợp lệ nếu chưa nối quyền |
| Tệp | UploadsController và ReporterEvidenceController tách vùng truy cập. Complete trả 202. OfflineUploadCreateRequestDto dùng admissionId, captureOriginId, upload | Bổ sung ánh xạ task/mission mới tới scope upload cũ. M31 là bước nối đề xuất, phải kiểm chữ ký và quyền từ thiết bị. Không dùng ID thử làm xác thực |

## 2. Thiết kế dữ liệu logic và giao dịch

Tên trong bảng mô tả trách nhiệm lưu trữ. Ưu tiên mở rộng thực thể phù hợp đã có. Đối chiếu EF trước khi quyết định tên bảng và chỉ mục. Mỗi mục có kiểm tra đồng thời bằng dữ liệu cô lập.

| Dữ liệu | Ràng buộc cần bảo vệ | Biên giao dịch và đối chiếu |
|---|---|---|
| Phiên bản chính sách và dòng | Unique projectId + revisionNo, unique revisionId + code. Khi phát hành so tập 6 mã, không đếm số dòng. Dòng không mở Fast Track có mode rõ. Có checklist, phương án và đơn vị tương ứng | Khóa theo dự án hoặc concurrency token, so baseRevisionId. Tạo revision và đổi con trỏ trong một giao dịch. Lưu thời điểm, PM, lý do. Không tự revoke V1 khi có V2 |
| Nhiệm vụ, phiên phân công, chỗ tuyến | Task giữ projectId, routeId ổn định, kind, snapshot, policyRevisionId, assignedAt và hạn. Tối đa một assignment hiện hành, unique nhiệm vụ + lần 0/1. Một chỗ đang giữ theo projectId + routeId | Tạo nháp kiểm policy. Giao kiểm lại và cùng giao dịch ghi chỗ tuyến, gắn bản theo giờ BE, tạo A và outbox. Hai lệnh cùng tuyến chỉ một thành công. B kế thừa mã việc, tổng lượt, policy và chỗ tuyến |
| Điểm xác minh và nguồn | verificationTargetId gắn task hoặc mission và pointId. Nguồn phản ánh có caseId và reportId, nguồn Crew dùng sourceResultId. Không suy diễn bằng khoảng cách. Mỗi nguồn có lịch sử liên hệ với lỗi | Kiểm quyền dự án và điểm. Ghi kết quả từng điểm và sự kiện cho PM. Chỉ case có đủ điều kiện mới kết luận. Tách nguồn cập nhật số lỗi thực tế và tiến độ từng báo cáo cùng giao dịch |
| Hồ sơ từng lỗi và bằng chứng | Unique assignmentId + clientResultId. Mã lỗi cục bộ duy nhất trong nhiệm vụ. File phải thuộc đúng phạm vi và VERIFIED. Mỗi ảnh có định danh gốc, vai trò, dấu thời gian và GPS khi cần | Một giao dịch cho từng dòng hợp lệ. Ghi kết quả, ảnh, biên nhận và outbox cùng nhau. Chặn gửi lại khác nội dung. Lỗi mới đủ FT tạo một hồ sơ đã làm. Không sinh thêm lệnh chờ thi công |
| Kế hoạch, phiên bản và vòng thi công | Unique packageId + revision, unique revision + defectId, unique round + defectId + attempt. Danh sách Fast Track chỉ tham chiếu | Khóa revision khi chốt. So tập dòng gửi với toàn bộ tập chờ, từ chối trùng/thiếu/thừa. Tất cả PASS mới duyệt. Một RETURN trả toàn bản. Duyệt sau thi công theo vòng, giữ lại dòng đạt |
| Drone và độ phủ | Mission → leg → clipRevision → verified file và telemetry. Phiên bản tuyến, dải, lý trình và nguồn kết quả AI có liên hệ | Tính hợp khoảng theo section và strip của các clip hợp lệ hiện hành. Chặn callback clip cũ ghi đè kết quả mới. Lưu lịch sử, không xóa vật lý. Vùng đang chờ thay phải hiện thiếu cho tới khi hợp lệ |
| Lịch sử và thông báo | Khóa lặp theo actor, phân công, tài nguyên, loại lệnh, khóa và hash yêu cầu. Outbox theo loại sự kiện và phiên bản | Kiểm quyền trước trả dữ liệu replay. Cùng ý định và nội dung trả lại kết quả. Cùng khóa khác body trả 409. Tác vụ nền không được tăng lượng, phát lại thông báo hoàn thành hoặc mở tuyến lần hai |

### Chuyển trạng thái phải khóa ở BE

- `DRAFT → OFFERED → ACCEPTED → IN_PROGRESS`. Bắt đầu được ghi cục bộ sau nhận và tải đủ. Không cần gọi mạng để thực hiện Fast Track. A từ chối về AWAITING_REPLACEMENT, vẫn giữ tuyến. W21 chuyển trực tiếp OFFERED hoặc AWAITING_REPLACEMENT sang OFFERED của B. Chỉ một lần. Khi W21 và M03 cùng ghi, ưu tiên giao dịch thành công đầu, lệnh sau trả 409 hoặc 412, không cấp hai quyền.
- SURVEY, MEASURE và FIELD mở tuyến khi M09 đã đối chiếu xong tất cả dòng bắt buộc. SURVEY trống được kết thúc. MEASURE không được bỏ điểm đã giao. FIELD cần kết quả từng mục tiêu. Không cho nộp thêm ảnh sau khi chốt. Nếu cần trở lại ngoài hiện trường sau khi đã đóng, lập chuyến mới theo quy tắc khóa tuyến và chính sách lúc giao mới.
- Kế hoạch NORMAL SUBMITTED → RETURNED hoặc APPROVED. Trình lại tạo revision mới. Chỉ APPROVED hiện hành mới giao. Thi công → SUBMITTED khi M10 đủ. PM kiểm tất cả dòng trong vòng, nếu còn REWORK mở vòng mới cho đúng các lỗi đó sau khi chấm xong vòng. Các dòng đạt kế thừa. Chỉ W31 mới chuyển CLOSED và giải phóng tuyến. Không cho Crew bỏ dòng hoặc PM đổi người sau nhận.
- Dòng Fast Track PENDING_PM → ACCEPTED, VERIFICATION_REQUIRED hoặc TO_NORMAL. Dòng đã chuyển NORMAL giữ ảnh và số đo làm lịch sử. Không sửa nhanh lần nữa. Dòng mới phát sinh trong NORMAL theo nhánh riêng, giữ nguyên mẫu số gói. Đếm khối lượng duy nhất theo kết quả và đơn vị, tách tổng đã nộp, đạt và chuyển NORMAL.
- Nếu PM hoặc Supervisor đổi dữ liệu liên kết khi lỗi đã có lần thi công mở, đề xuất trả source_conflict và giữ nguyên chứng cứ để PM rà thủ công. Không chuyển nhầm bằng chứng qua lỗi khác. Tính lại số lượng công bố, không công bố hoàn tất khi còn bất kỳ lỗi liên quan chưa đóng.
- GPS tuyến dùng phép chiếu lên đoạn gần nhất, tính bằng mét phù hợp hệ tọa độ. Xét mặt cắt đầu cuối theo hướng tuyến, không dùng khoảng cách đến đỉnh. Dùng chung dữ liệu hình học có phiên bản giữa BE và Mobile. Test tuyến cong, hai tuyến song song, điểm gần đầu nhưng chiếu vượt mặt cắt. Với dữ liệu thiếu chặn quyết định điều phối hoặc cấp phép mới, giữ hồ sơ có thật.
- Drone minh họa 10 km gồm các chặng [0,3000), [3000,6000), [6000,9000), [9000,10000]. Đoạn 2600–3400 nhận 400 m từ mỗi chặng đầu trên cùng dải. Hợp các khoảng giao sau khi cắt theo từng đoạn và dải. Nếu bề rộng yêu cầu nhiều dải thì kiểm từng dải. Không kết luận đủ bằng số clip. Nếu có clip thay thế, loại độ phủ cũ của đúng chặng, không cộng chồng. Không tự đặt ngưỡng độ phủ khác với cấu hình khảo sát.

## 3. Thứ tự triển khai và tiêu chí bàn giao độc lập

Có thể mở từng nhóm sau khi tích hợp đúng phần phụ thuộc. Không gắn cờ sẵn sàng chỉ vì route đã tồn tại. Mỗi nhóm kiểm cả quyền, dữ liệu lưu sau khởi động lại, hợp đồng lỗi và đường cũ có thể đi vòng.


### B0 · Dữ liệu chuẩn và đo hợp đồng

**Phụ thuộc** · Bắt đầu ngay. **Phạm vi** · W01, M11–M14, M20–M30.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/DefectTypeAdministrationController.cs`
- `RoadGuardSystem.Services/Implementations/Defects/DefectTypeAdminService.cs`
- `RoadGuardSystem.API/Controllers/DefectTypesController.cs`
- `RoadGuardSystem.API/Controllers/UploadsController.cs`
- `RoadGuardSystem.API/Controllers/ReporterEvidenceController.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. So sáu nhãn với trọng số và mapping. Viết fixture tài khoản từng vai trò và hai dự án cách ly. Đối chiếu header cookie hoặc Bearer, problem details, file version. Thử Sup POST/PUT và cập nhật trạng thái phải bị từ chối, GET đúng quyền vẫn chạy.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. Tài liệu client và JSON cùng phiên bản. Kiểm API cũ còn dùng được cho hồ sơ hợp lệ.

### B1 · Chính sách và phép đo

**Phụ thuộc** · B0. **Phạm vi** · W01–W06.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/RepairPoliciesController.cs`
- `RoadGuardSystem.Services/Implementations/Repairs/RepairPolicyService.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairPolicyRepository.cs`
- `RoadGuardSystem.BusinessObjects/Repairs/RepairPolicyAndAuthorization.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairFtEligibility.cs`
- `RoadGuardSystem.Repositories/Implementations/Offline/FastTrackOfflineAuthority.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FastTrackPreparation.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Kiểm đúng 6/6, thiếu, trùng, nháp, V1 và V2. Viết test vector riêng từng giới hạn, checklist và mất dữ liệu. So nguyên mm³ với ngưỡng quy đổi. Bỏ giới hạn 24 giờ khi cấp và kiểm lại, giữ điều kiện hết hạn thực.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. Chặn phát hành khi còn task Crew có thể dùng revision, kể cả chờ đồng bộ. Hai lần cập nhật cùng base chỉ một lần thành công. Sau khi task cũ đóng, đối soát revision cũ và revision mới riêng.

### B2 · Giao và nhận

**Phụ thuộc** · B1. **Phạm vi** · W17–W21, W39–W40, M01–M06.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/FieldInspectionWorkflowController.cs`
- `RoadGuardSystem.Services/Implementations/Inspections/FieldInspectionWorkflowService.cs`
- `RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs`
- `RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Handover.cs`
- `RoadGuardSystem.Repositories/Implementations/Offline/OfflineWorkflowRepository.Sync.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Kiểm hai giao dịch song song giao cùng tuyến, nhận đồng thời với chuyển, A từ chối rồi B nhận. Đọc lịch sử, cấm nhận offline và thay sau nhận. Giao trọn gói kèm snapshot, quyền và hạn. Phân biệt quyền PM/Crew ở GET dùng chung.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. A01–A03 và A14 qua HTTP. Hai máy không thể cùng nhận. B chỉ có ACCEPT. Một tuyến giữ trong cả thời gian chờ B.

### B3 · Kết quả, offline, hậu kiểm

**Phụ thuộc** · B1 + B2. **Phạm vi** · W22–W23, M07–M10, M25–M31.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/FieldDiscoveryController.cs`
- `RoadGuardSystem.Services/Implementations/Inspections/FieldDiscoveryService.cs`
- `RoadGuardSystem.Repositories/Implementations/Inspections/FieldDiscoveryRepository.Submissions.cs`
- `RoadGuardSystem.Services/Implementations/Offline/OfflineWorkflowService.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FieldDiscovery.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.Offline.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FastTrackIntake.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairLateClaimRepository.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Test mới phát hiện, đồng bộ lại, offline qua giờ 25, ảnh vừa hết hạn, thiết bị cũ, nguồn nhập hộ và lỗi hash. Đăng ký nguồn trước tải, ký và xác minh qua cơ chế hiện hữu. Nhận từng dòng. Bảo toàn ảnh gốc nếu thông tin đo và kết quả không khớp.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. A07–A10 và A13–A14. Kiểm trạng thái sau khi gửi trùng. Một lỗi chỉ một lần tính. Mọi đường import và late claim phải chặn nguồn hết quyền.

### B4 · Reporter, AI và kho

**Phụ thuộc** · B0. Dùng B2/B3 khi ghép FIELD. **Phạm vi** · W07–W16, W35–W37, W41, M11–M14.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/ReportsController.cs`
- `RoadGuardSystem.Repositories/Implementations/Reports/ReporterLifecycleRepository.cs`
- `RoadGuardSystem.Repositories/Implementations/Cases/RoutingMapRepository.Decisions.cs`
- `RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs`
- `RoadGuardSystem.Repositories/Implementations/Cases/ReporterRepairProgress.cs`
- `RoadGuardSystem.Repositories/Implementations/Defects/CandidateDecisionRepository.cs`
- `RoadGuardSystem.Repositories/Implementations/Defects/CandidateDecisionRepository.SourceReads.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Test điểm 60 m, ngoài hai đầu, yêu cầu bổ sung và đánh giá lại. Tạo R17 có nhiều nguồn, tách một nguồn về D2. Dữ liệu FIELD/DRONE trả theo target. Bảo vệ danh tính và ảnh. Tách chiếu dữ liệu công khai khỏi dữ liệu PM.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. A08, A11, A16. Một kết quả chỉ về đúng Case, nguồn chưa đủ không kết luận. R17 hiện 1/2, hoàn tất đúng một lần khi 2/2.

### B5 · NORMAL

**Phụ thuộc** · B2 + B3 + B4. **Phạm vi** · W24–W31, M07–M10.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/RepairPackagesController.cs`
- `RoadGuardSystem.API/Controllers/RepairExecutionController.cs`
- `RoadGuardSystem.Services/Implementations/Repairs/RepairWorkflowService.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.Producing.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.Execution.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.Lifecycle.cs`
- `RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.ReviewRequests.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Tạo bản ba dòng, trả một, thử giao qua lệnh cũ. Duyệt lại và giao nguyên gói. 2/3 cấm PM duyệt. 3/3 nhưng chưa nộp vẫn cấm. Gửi đủ rồi trả một lỗi, giữ hai dòng còn lại. Test lần hai và xác nhận Sup.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. A04–A06, A15. Chỉ giao bản đã duyệt, không xóa dòng đạt, không mở tuyến đến khi Sup xác nhận.

### B6 · Drone nhiều chặng

**Phụ thuộc** · B0. Ghép B4 khi có nguồn xác minh. **Phạm vi** · W32–W34, W38–W40, M15–M19, M25–M29, M32.

**Điểm đọc và sửa dự kiến**

- `RoadGuardSystem.API/Controllers/SurveyV2Controller.cs`
- `RoadGuardSystem.Services/Implementations/Surveys/SurveyV2Service.cs`
- `RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.Dataset.cs`
- `RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.GpsSupplement.cs`
- `RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.Completion.cs`
- `RoadGuardSystem.Repositories/Implementations/Processing/AiVideoWorkRepository.cs`

- [ ] Viết kiểm thử tái hiện theo các ca sau. Tạo bốn chặng cắt các đoạn không đều, kiểm đúng quyền Operator trước ký URL. Thay chặng ba, chặn callback từ bản cũ và gửi trùng. Không tự chạy suy luận khi thiếu GPS khả dụng.
- [ ] Chạy test mới và ghi rõ chỗ chưa đạt. Sửa từ quy tắc miền đến giao dịch lưu rồi mới nối HTTP. Kiểm lại đường gọi cũ bằng cùng tập điều kiện.
- [ ] Chạy kiểm thử suy giảm, so status, body, version, outbox và dữ liệu sau khi gửi lại.
- [ ] Gửi nhóm FE mã thao tác đã bật cùng bằng chứng. A12. Ba chặng tốt giữ nguyên, đoạn giữa được tính đủ đúng một lần. Kiểm cả vi phạm khác dải và GPS đứt.

## 4. Ma trận BE phải cung cấp

### Những điểm dễ tích hợp sai

**Mốc mã nguồn** · Đối chiếu tĩnh 347 khai báo HTTP trong 66 tệp Controllers tại `355e70da`. Đếm theo phương thức và mẫu đường dẫn đã chuẩn hóa tham số. Hai cặp đọc chung làm cho 74 mã thao tác tương ứng 72 cặp method và path. Trong đó 16 cặp đã có route và 56 cặp đề xuất bổ sung. Sự tồn tại của route chưa chứng minh quyền, dữ liệu và trạng thái đích đã hoạt động. x-baseline-controller ghi nguồn khi có. Mã be_post_projects_projectId_offline_sync là phụ thuộc ký hiện hành, ngoài 74 mã W/M.

| ID | Căn cứ trong BE | Việc cần thực hiện và điều kiện nghiệm thu |
|---|---|---|
| W01 | DefectTypesController.List chỉ cho PM, trả mảng DefectTypeOptionDto | Mở quyền đọc cho Sup theo vai trò. Giữ dạng mảng code/name. Không tạo endpoint riêng theo dự án. Chặn ghi qua DefectTypeAdministrationController. PM và Sup thấy đủ sáu mã, Crew lấy danh mục trong gói |
| W02–W06 | RepairPoliciesController quản lý bản theo loại | Giữ logic kiểm tra hạn và phiên bản. Dùng tài nguyên fast-track-policies để quản lý bản gồm sáu dòng. Không ghép sáu lệnh publish trên trình duyệt |
| W07–W09 | CaseRoutingController.Candidates/Decide, CasesController.Triage | Tái sử dụng kiểm tra quyền, tọa độ và phiên bản. API đánh giá nguồn hỗ trợ reportId. Lệnh điều phối phải ràng buộc reportId, Case, phiên bản đánh giá và tuyến thuộc đúng dự án. Khoảng cách do BE tính lại. Không gửi DTO rút gọn vào action cũ. Chặn đường cũ đi vòng giới hạn 60 m |
| W10–W11 | CaseWorkflowDtos.cs, CaseWorkflowService.cs và CaseWorkflowRepository.cs phần conclude | Trả ETag Case và ánh xạ nguồn đã xác minh tới evidenceIds được phép dùng. CaseConclusionDto từ chối trường lạ. INSUFFICIENT là trạng thái xác minh nguồn. NEEDS_EVIDENCE là kết luận hợp lệ. Nối FIELD/DRONE và kiểm tra quyền, điểm, báo cáo, bằng chứng đã xác minh trước khi gỡ chặn source_not_ready. Không hạ tiêu chuẩn kiểm chứng. Test báo cáo khác dự án và thao tác đồng thời |
| W14–W15 | DefectsController.List hiện lọc segmentId, type, status, pageSize và cursor | Dùng tài nguyên con worklist cho tuyến và nguồn. Tái sử dụng truy vấn theo dự án, kiểm tra tuyến. Tránh tình huống server cũ bỏ qua routeId và trả lỗi của cả dự án. Khi W15 ghi, xác minh ETag tập dữ liệu theo tuyến. Đổi trang không đổi phạm vi phiên bản |
| W24–W31 | DiscoveryCollectionsController.RepairPackages trả RepairPackageSummary một defectId. RepairPackagesController.Create nhận RepairPackageCreateInput có một DefectId | Dùng GET và POST trên submissions cho trình nguyên đợt. Đọc packageId và planRevisionId trả về. Trình lại ghi bản mới, kiểm previousRevisionId còn là bản bị trả mới nhất. Không chấp nhận hai bản cùng kế thừa một phiên bản. Không ánh xạ gói nhiều lỗi về một lỗi đại diện |
| M11–M14 | ReportsController và ReporterLifecycleRepository.ProjectAsync | Giữ UNASSIGNED/ASSIGNED. M14 trả cả ảnh cũ và ảnh mới, nối supplementId, không sinh báo cáo thứ hai. M13 chỉ hiển thị nội dung được phép công bố |
| M20–M31 | ReporterEvidenceController, UploadsController và OfflineWorkflowController | Tách vùng tải của Reporter, Crew và Operator. Giữ 202 khi complete. Chờ kiểm tra file xong trước khi nộp. M31 chỉ đối chiếu nguồn. ID cũ không được gắn lại vào hồ sơ mới sau reset |

### Danh sách thao tác

Mỗi dòng tra theo operationId trong OpenAPI tương ứng. Hai endpoint dùng chung đường đọc W18/M02 và W33/M16 phải chiếu theo vai trò từ phiên đăng nhập. Không phân quyền theo tiền tố W hoặc M do FE gửi. Tất cả URI dưới đây bao gồm prefix. Giữ mặc định từ chối khi thiếu project scope.

| ID | Vai trò | Route | HTTP thành công | Điều kiện If-Match | Phạm vi |
|---|---|---|---|---|---|
| W01 | PM / Supervisor | `GET /api/v1/catalog/defect-types` | 200 | — | Hiện có · DefectTypesController.List cho PM, bổ sung quyền đọc của Sup |
| W02 | PM | `GET /api/v1/projects/{projectId}/fast-track-policies/current` | 200 | — | Đề xuất |
| W03 | PM | `POST /api/v1/projects/{projectId}/fast-track-policies/drafts` | 201 | — | Đề xuất |
| W04 | PM | `GET /api/v1/projects/{projectId}/fast-track-policies/drafts/{draftId}` | 200 | — | Đề xuất |
| W05 | PM | `POST /api/v1/projects/{projectId}/fast-track-policies/drafts/{draftId}/publish` | 201 | W04 | Đề xuất |
| W06 | PM / Supervisor | `GET /api/v1/projects/{projectId}/fast-track-policies/revisions/{revisionId}` | 200 | — | Đề xuất |
| W07 | Supervisor | `GET /api/v1/cases/{caseId}/routing?reportId={reportId}` | 200 | — | Đề xuất |
| W08 | Supervisor | `POST /api/v1/cases/{caseId}/route` | 200 | W07 | Đề xuất |
| W09 | Supervisor | `POST /api/v1/cases/{caseId}/supplement-requests` | 201 | W07 | Đề xuất |
| W10 | PM | `GET /api/v1/cases/{caseId}/verification` | 200 | — | Đề xuất |
| W11 | PM | `POST /api/v1/cases/{caseId}/conclusions` | 200 | W10 | Hiện có · CasesController.Conclude, cần nối nguồn FIELD và DRONE |
| W12 | PM | `GET /api/v1/projects/{projectId}/ai-candidates?missionId={missionId}` | 200 | — | Đề xuất |
| W13 | PM | `POST /api/v1/projects/{projectId}/ai-candidates/{candidateId}/decision` | 200 | phiên bản dòng W12 | Đề xuất |
| W14 | PM / Supervisor | `GET /api/v1/projects/{projectId}/defects/worklist?routeId={routeId}` | 200 | — | Đề xuất |
| W15 | PM | `POST /api/v1/projects/{projectId}/routes/{routeId}/source-decisions` | 200 | W14 | Đề xuất |
| W16 | PM / Supervisor | `GET /api/v1/projects/{projectId}/routes/{routeId}/density?from=2026-12-01&to=2026-12-14` | 200 | — | Đề xuất |
| W17 | PM / Supervisor | `GET /api/v1/projects/{projectId}/crew-tasks?routeId={routeId}` | 200 | — | Đề xuất |
| W18 | PM / Supervisor | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}` | 200 | — | Đề xuất |
| W19 | PM | `POST /api/v1/projects/{projectId}/crew-tasks` | 201 | — | Đề xuất |
| W20 | PM | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/assign` | 200 | W18 ở DRAFT | Đề xuất |
| W21 | PM | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/reassign` | 200 | W18 | Đề xuất |
| W22 | PM / Supervisor | `GET /api/v1/projects/{projectId}/results?taskId={taskId}` | 200 | — | Đề xuất |
| W23 | PM | `POST /api/v1/projects/{projectId}/results/{resultId}/review` | 200 | phiên bản dòng W22 | Đề xuất |
| W24 | PM / Supervisor | `GET /api/v1/projects/{projectId}/repair-packages/submissions` | 200 | — | Đề xuất |
| W25 | PM | `POST /api/v1/projects/{projectId}/repair-packages/submissions` | 201 | — | Đề xuất |
| W26 | PM / Supervisor | `GET /api/v1/projects/{projectId}/repair-packages/{packageId}` | 200 | — | Đề xuất |
| W27 | Supervisor | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/decision` | 200 | W26 | Đề xuất |
| W28 | PM | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/dispatch` | 201 | W26 | Đề xuất |
| W29 | PM / Supervisor | `GET /api/v1/projects/{projectId}/repair-packages/{packageId}/execution` | 200 | — | Đề xuất |
| W30 | PM | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/attempts/{attemptId}/review` | 200 | phiên bản dòng W29 | Đề xuất |
| W31 | Supervisor | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/final-confirmation` | 200 | W29 | Đề xuất |
| W32 | PM | `POST /api/v1/projects/{projectId}/drone-missions` | 201 | — | Đề xuất |
| W33 | PM | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}` | 200 | — | Đề xuất |
| W34 | PM | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/supplements` | 200 | W33 | Đề xuất |
| W35 | PM / Supervisor | `GET /api/v1/projects/{projectId}/evidence/{fileId}?sourceId={sourceId}` | 200 | — | Đề xuất |
| W36 | Supervisor | `GET /api/v1/routing-inbox` | 200 | — | Đề xuất |
| W37 | PM | `GET /api/v1/projects/{projectId}/verification-inbox` | 200 | — | Đề xuất |
| W38 | PM | `GET /api/v1/projects/{projectId}/drone-missions` | 200 | — | Đề xuất |
| W39 | PM / Supervisor | `GET /api/v1/projects/{projectId}/routes/{routeId}` | 200 | — | Đề xuất |
| W40 | PM | `GET /api/v1/projects/{projectId}/assignees?routeId={routeId}&role=CREW` | 200 | — | Đề xuất |
| M01 | Crew | `GET /api/v1/me/crew-tasks` | 200 | — | Đề xuất |
| M02 | Crew | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}` | 200 | — | Đề xuất |
| M03 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/accept` | 200 | M02 | Đề xuất |
| M04 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/decline` | 200 | M02 | Đề xuất |
| M05 | Crew | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId={assignmentId}` | 200 | — | Đề xuất |
| M06 | Crew | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}` | 200 | — | Đề xuất |
| M07 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/result-batches` | 200 | — | Đề xuất |
| M08 | Crew | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/progress` | 200 | — | Đề xuất |
| M09 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/complete` | 200 | M08 | Đề xuất |
| M10 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/submit-normal` | 200 | M08 | Đề xuất |
| M11 | Reporter | `POST /api/v1/reports` | 201 | — | Hiện có · ReportsController.Create |
| M12 | Reporter | `GET /api/v1/reports/{reportId}` | 200 | — | Hiện có · ReportsController.Read |
| M13 | Reporter | `GET /api/v1/me/reports/{reportId}/progress` | 200 | — | Đề xuất |
| M14 | Reporter | `POST /api/v1/reports/{reportId}/supplements` | 200 | M12 | Hiện có · ReportsController.Supplement, bổ sung hành vi |
| M15 | Operator | `GET /api/v1/me/drone-missions` | 200 | — | Đề xuất |
| M16 | Operator | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}` | 200 | — | Đề xuất |
| M17 | Operator | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/response` | 200 | M16 | Đề xuất |
| M18 | Operator | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/legs/{legId}/clips` | 202 | M16 | Đề xuất |
| M19 | Operator | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/coverage` | 200 | — | Đề xuất |
| M20 | Reporter | `POST /api/v1/reporter-evidence/uploads` | 201 | — | Hiện có · ReporterEvidenceController |
| M21 | Reporter | `POST /api/v1/reporter-evidence/uploads/{uploadId}/part-urls` | 200 | — | Hiện có · ReporterEvidenceController |
| M22 | Reporter | `POST /api/v1/reporter-evidence/uploads/{uploadId}/complete` | 202 | M20 hoặc M23 | Hiện có · ReporterEvidenceController |
| M23 | Reporter | `GET /api/v1/reporter-evidence/uploads/{uploadId}` | 200 | — | Hiện có · ReporterEvidenceController |
| M24 | Reporter | `GET /api/v1/reporter-evidence/files/{fileId}` | 200 | — | Hiện có · ReporterEvidenceController |
| M25 | Crew / Operator | `POST /api/v1/uploads` | 201 | — | Hiện có · UploadsController |
| M26 | Crew / Operator | `POST /api/v1/uploads/{uploadId}/part-urls` | 200 | — | Hiện có · UploadsController |
| M27 | Crew / Operator | `POST /api/v1/uploads/{uploadId}/complete` | 202 | M25 hoặc M28 | Hiện có · UploadsController |
| M28 | Crew / Operator | `GET /api/v1/uploads/{uploadId}` | 200 | — | Hiện có · UploadsController |
| M29 | Crew / Operator | `GET /api/v1/files/{fileId}` | 200 | — | Hiện có · UploadsController |
| M30 | Crew | `POST /api/v1/offline/uploads` | 201 | — | Hiện có · UploadsController.CreateOffline |
| M31 | Crew | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions` | 201 | — | Đề xuất |
| M32 | Operator | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/eligible-drones` | 200 | — | Đề xuất |
| W42 | PM | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/deadline` | 200 | phiên bản nhiệm vụ W18 | Đề xuất |

| W41 | Supervisor | `GET /api/v1/cases/{caseId}/reports/{reportId}/files/{fileId}` | 200 | — | Đề xuất |

## 5. Trước khi bàn giao server

1. **Phạm vi đã chốt.** Có thể dựng một database mới cô lập cho kiểm thử hoặc một đợt phát hành đã được chủ sở hữu môi trường phê duyệt. Không được `DROP DATABASE`, xóa hoặc thay thế database dùng chung hay database vận hành để né migration. Không sửa lịch sử migration đã áp dụng. Không xóa kho tệp, mã nguồn, dữ liệu trên thiết bị hoặc database khác. Bản bàn giao không thực thi lệnh quản trị.
2. **Kế hoạch migration và phục hồi.** Dùng migration cộng thêm, backfill có kiểm tra và tương thích hai chiều trong thời gian chuyển đổi. Chỉ tạo lại database tạm sau khi đã sao lưu và thử phục hồi. Thực hiện theo mục 6 trước khi đổi ứng dụng. Giữ khả năng khôi phục cặp ứng dụng và database cũ nếu kiểm thử không đạt. Các quy tắc lưu lịch sử trong B0–B6 vẫn áp dụng.
3. **Xác thực tệp.** Đối chiếu quyền ký upload, targetId và mục đích cho Crew, Drone, Reporter. Dùng cơ chế thiết bị hiện hữu để kiểm chứng signed batch theo OfflineWorkflowController.Synchronize, mốc giờ và captureOriginId trước admission. M31 chỉ tra kết quả nguồn đã ghi, không thay giao thức ký hoặc cấp mới cho nguồn không xác định. Đối chiếu crewOfflineJournal.ts và crewFieldTaskRecovery.ts. Giữ riêng manifest chuyển thiết bị, không dùng thay cho đồng bộ trực tiếp. Kiểm A gửi sau chuyển, file dự án khác, kết quả sớm khi tệp VERIFYING và đường tải cũ.
4. **Test có kiểm soát.** Chạy tại root của checkout triển khai. Lệnh dưới là kế hoạch, chưa phải kết quả. Chỉ chạy lớp ghi dữ liệu sau khi trỏ tới test DB và lưu trữ riêng.

```powershell
dotnet build RoadGuardSystem.API/RoadGuardSystem.API.csproj
dotnet test tests/RoadGuardSystem.UnitTests/RoadGuardSystem.UnitTests.csproj --filter "FullyQualifiedName~Repairs|FullyQualifiedName~Inspections|FullyQualifiedName~Offline|FullyQualifiedName~Surveys|FullyQualifiedName~Cases|FullyQualifiedName~Reports|FullyQualifiedName~Defects"
dotnet test tests/RoadGuardSystem.ApiTests/RoadGuardSystem.ApiTests.csproj
dotnet test tests/RoadGuardSystem.IntegrationTests/RoadGuardSystem.IntegrationTests.csproj
```

5. **Bàn giao một nhóm đã bật.** Ghi môi trường, base URL, commit BE, phiên bản hợp đồng, ID W/M đã bật, biến thể còn thiếu, test accounts theo vai trò qua kênh riêng, ID dữ liệu kiểm thử, cách tạo lại dữ liệu, kết quả HTTP và lỗi đã biết. FE chạy một ca thành công, một ca bị chặn, một ca mất phản hồi và đối chiếu lại sau tải lại. Chưa xác nhận tương thích nếu chỉ mock đạt.
6. **Đối soát R17.** Đi từ M11 tới W36, W07, W08, W37, W19, W20, M03, M05, M07, W22, W23, W10, W11 rồi M13. Lặp qua W32 thay cho FIELD. Chứng minh cùng reportId, không tạo kết luận cho điểm không liên quan. Thêm một NORMAL và một Fast Track. Kiểm tổng sau đăng nhập lại bằng từng tài khoản. Thử lại với chính sách đổi trong lúc offline.


## 6. Checklist khởi tạo và kiểm chứng dữ liệu

**Trước khi thực hiện** · Mốc này chỉ mô tả kế hoạch. Chưa xác định tên database triển khai và chưa chạy migration hay thao tác xóa. Khi triển khai, đối chiếu deploy/server/SERVER-RULES.md, chủ sở hữu môi trường, đúng máy chủ, tên database và phạm vi đã duyệt. Không in chuỗi kết nối. Không dùng `DROP DATABASE` trên môi trường dùng chung hoặc vận hành. Nếu chưa xác định duy nhất đích thì dừng.

| Bước | Người thực hiện | Điều kiện qua bước |
|---|---|---|
| 1. Cô lập đợt cũ | Người vận hành và BE | Dừng nhận ghi, tạm ngưng worker, outbox và callback liên quan. Kiểm kê gói đang làm, hàng đợi, dữ liệu chưa đồng bộ, upload và tác vụ AI. Xác định đúng nơi giữ ảnh, bucket và tác vụ dọn tệp. Không để job cũ nhặt dữ liệu mới |
| 2. Bảo toàn và phục hồi thử | Người vận hành | Sao lưu database kèm mốc code, migration, tham chiếu file và cấu hình cần khôi phục. Thử phục hồi vào đích cô lập. Kiểm tra số bản ghi mốc và đọc thử tệp liên quan. Nếu thất bại, giữ nguyên DB cũ |
| 3. Migration an toàn | BE và người phụ trách migration | Ưu tiên migration cộng thêm trên DB hiện hành, tạo cột/bảng/index mới rồi backfill theo lô. Chỉ dựng DB mới tách biệt cho test hoặc đợt đã được duyệt. Không drop DB dùng chung, không sửa migration đã áp dụng. Kiểm schema, khóa ngoại, unique, rowversion, chỉ mục, trigger và quyền |
| 4. Dữ liệu kiểm thử | BE | Kiểm DatabaseSeeder.cs, IdentityRoleSeedStep.cs và nguồn seed dành cho sandbox. Kiểm SandboxSeedGuard trước khi dùng. Tạo tài khoản giả theo vai trò và dự án mẫu bằng dữ liệu kiểm thử riêng. Chạy khởi tạo lại không nhân đôi. Không dùng mật khẩu mẫu hoặc seed Postman trong môi trường vận hành. Database tạm phải được đánh dấu rõ là disposable |
| 5. Cô lập thiết bị và tệp | BE, Web, Mobile | Công bố mã đợt dữ liệu mới, làm mất hiệu lực phiên, grant, đăng ký và khóa công việc cũ theo phạm vi. Tách cache và dữ liệu chờ theo môi trường, người dùng, phiên bản dữ liệu. Kiểm server từ chối phát lại ảnh, hàng đợi, callback cũ kể cả khi trùng mã demo. Giữ bản chờ để đối soát, không tự gửi lại |
| 6. Kiểm thử và mở ghi | BE và FE | Chạy ca dưới đây, sau đó ca A01–A35. Kiểm đăng nhập, quyền chéo, upload có xác minh, đọc lại sau tải lại trang hoặc khởi động máy, outbox đúng một lần. Bật từng nhóm đã có bằng chứng |
| 7. Phục hồi nếu lỗi | Người vận hành | Ngừng ghi, giữ riêng thay đổi sau khi chuyển, đối chiếu tệp. Khôi phục đúng cặp bản ứng dụng và database trước đó. Kiểm lỗi mồ côi, quyền, lịch sử và hàng đợi trước khi mở lại. Không trộn hồ sơ của hai đợt |

**Đề xuất mã đợt dữ liệu** · Phát hành một datasetId mới qua cấu hình môi trường đáng tin cậy khi tạo lại database. Đây là thông tin triển khai, không tự thêm vào DTO cũ. Cả hai FE so sánh trước khi đồng bộ. Nếu chưa tải được cấu hình mới, giữ hàng đợi và thử lại khi có mạng. BE vẫn phải kiểm phiên, thiết bị, nguồn, quyền và đợt của dữ liệu ở phía máy chủ. Không dùng một giá trị do FE tự khai làm bằng chứng. Đổi bản chính sách không làm đổi datasetId.

| Ca bổ sung | Chuẩn bị | Kết quả cần có |
|---|---|---|
| DB01 | DB sạch, chạy schema rồi seed kiểm thử hai lần | Không trùng tài khoản, mã loại, phân công. Chính xác sáu mã danh mục |
| DB02 | Một dự án trống chính sách, một dự án có V1, hai tuyến, hai Crew, PM, Sup, Operator, Reporter | Dự án thiếu bị chặn. Giao V1, giữ task mở thì thử phát hành V2 phải bị chặn; sau khi task đóng mới phát hành V2, task mới nhận dùng V2. Không lẫn quyền qua dự án |
| DB03 | Thiết bị và worker còn dữ liệu trước khi dựng lại | Không tái tạo việc cũ, phát lại thông báo, cộng m³, tạo lỗi hoặc gắn nhầm ảnh. Thiết bị giữ bản cách ly |
| DB04 | Khôi phục thử, kiểm cả bản ghi có ảnh và hồ sơ cũ | Đọc đúng tệp theo quyền. Dừng chuyển nếu ảnh mất, khóa ngoại sai hoặc nhầm môi trường |
| DB05 | Mở lại theo nhóm với gói hai lỗi, R17 và tuyến 10 km | W24/W25 không rơi về lệnh một lỗi. W11 gửi evidenceIds. Drone đủ bốn chặng. Ghi riêng kết quả mock và thật |

**Hồ sơ bàn giao môi trường** · Ghi người phụ trách, mã đợt, commit, migration, thời gian bắt đầu và kết thúc, kết quả khôi phục thử, trạng thái từng DB01–DB05, mã thao tác đã bật, lỗi tồn và quyết định mở ghi. Không đưa mật khẩu, token, liên kết ký còn hiệu lực hoặc bản sao dữ liệu thật vào gói FE.


## 7. Rà soát rủi ro nghiệp vụ và cơ sở dữ liệu trước khi sửa BE

Phần này là cổng bắt buộc trước khi đổi entity, DTO, constraint hoặc migration. Nhãn **CURRENT_VERIFIED** chỉ mô tả mã đọc được tại `355e70daf2a347d752fe239c65403ea6c8379d02`. Nhãn **TARGET_CONFIRMED** là quyết định nghiệp vụ đã chốt. Cột migration là kế hoạch **PROPOSED**, chưa phải lệnh được phép chạy.

| Yêu cầu đã chốt | Trường, bảng, index hoặc trigger hiện hành | Xung đột có thể làm lỗi DB | Thay đổi cần thiết | Rủi ro migration và dữ liệu | Kiểm thử bắt buộc |
|---|---|---|---|---|---|
| **TARGET_CONFIRMED** Chuyến khảo sát toàn tuyến được phép kết thúc với 0 lỗi | **CURRENT_VERIFIED** `FieldInspectionTask.DefectId` là non-null, factory và `FieldInspectionTaskConfiguration` gọi `IsRequired`, FK và index đều theo `DefectId` | Tạo SURVEY không có lỗi sẽ vướng `Guid.Empty`, FK hoặc check `Source` | Tách task cấp tuyến khỏi dòng kết quả, hoặc cho `DefectId` nullable riêng cho SURVEY. `DefectId` vẫn bắt buộc trên kết quả, measurement và defect mới | Backfill task cũ giữ nguyên defect. Không đổi nullable trước khi rà trigger, query, DTO và index. Cần đường đọc tương thích trong thời gian chuyển đổi | Tạo SURVEY 0 lỗi, SURVEY có nhiều điểm, nộp lại idempotent, kết thúc và mở khóa tuyến |
| **TARGET_CONFIRMED** Một gói NORMAL có nhiều lỗi, mỗi lỗi có tiến độ riêng | **CURRENT_VERIFIED** `RepairPackage.DefectId` bắt buộc. `RepairPackage.Create`, `AddItem`, `AddTemporarySafety`, config và trigger scope yêu cầu mọi obligation/item cùng một `DefectId` | Gói hai hoặc nhiều lỗi sẽ bị domain guard hoặc trigger từ chối, còn DTO summary chỉ trả một lỗi | Bỏ anchor lỗi ở package hoặc đổi thành nullable legacy. Giữ `DefectId` trên `RepairObligation`, `RepairItem`, attempt và decision. Kiểm project, route, package thay cho một defect | Existing single-defect package phải đọc được. Trigger, FK, completion query, summary, export và khóa tuyến phải cùng đổi. Không gán lỗi đại diện | Tạo gói 2/3 lỗi, một lỗi trả lại trước sửa, nộp đủ mới mở PM review, Supervisor xác nhận cuối |
| **TARGET_CONFIRMED** Một bản chính sách dự án phải đủ 6 mã cố định | **CURRENT_VERIFIED** `RepairPolicyRevision` có một `DefectTypeCode`, measurement owned rows theo revision. `RepairPolicyDraftChange` cũng chứa một loại | Có thể publish revision chỉ có ổ gà, nhưng BE lại phải chặn giao khi thiếu năm loại còn lại. Dễ tạo con trỏ không đầy đủ hoặc ghép nhầm revision | Dùng header revision + bảng rule theo `DefectTypeCode`, unique `(PolicyRevisionId, DefectTypeCode)`. Publish kiểm đủ đúng sáu mã, không trùng và không thiếu. Giữ revision cũ bất biến | JSON measurement cũ cần đọc tương thích. Không sửa revision đã pin. Backfill mỗi revision cũ thành trạng thái legacy hoặc tạo revision mới đủ sáu dòng | Thiếu 1 mã, trùng mã, publish khi còn task pin V1 phải bị chặn; sau khi task cũ đóng mới publish V2, task cũ vẫn đọc V1 |
| **TARGET_CONFIRMED** Policy được pin lúc giao, đổi sau đó chỉ áp dụng task mới | **CURRENT_VERIFIED** `RepairExecutionAuthorization.PolicyRevisionId` có FK và unique theo task. Task hiện hành có mode/source/purpose checks | Nếu đổi FK hoặc thay con trỏ current sẽ làm task cũ dùng policy mới, gây sai số đo và quyền offline | Lưu immutable `PolicyRevisionId` trên task/assignment/authorization/bundle. Không cập nhật hàng đã giao. Dùng revision mới cho giao sau | Backfill task cũ phải xác định revision theo thời điểm giao. Không tự chọn policy current khi dữ liệu thiếu | Task 07:00 pin V1. Khi task còn mở, publish V2 lúc 09:00 bị chặn. Sau khi task đóng, publish V2 thành công; task mới sau đó dùng V2 |
| **TARGET_CONFIRMED** Survey, measure, FIELD, Fast Track và NORMAL có tổ hợp nguồn riêng | **CURRENT_VERIFIED** `CK_FieldInspectionTasks_Source`, `CK_FieldInspectionTasks_RepairMode`, factory `CreateOperational` hiện giới hạn `SourceKind`, `Purpose`, `SurveyId`, `RepairItemId` | Task route-level survey, lỗi mới FIELD, Fast Track không có repair item trước và verification task có thể bị check hoặc factory chặn | Lập matrix hợp lệ cho `TaskMode × SourceKind × Purpose × SurveyId × RepairItemId × DefectId`. Nới check có điều kiện, không bỏ check toàn bộ | Thay constraint khi dữ liệu cũ đang có tổ hợp chưa được matrix hóa sẽ fail migration hoặc làm đọc cũ lỗi | Test tất cả tổ hợp hợp lệ và 10 tổ hợp invalid. Chạy SQL check trên snapshot trước migration |
| **TARGET_CONFIRMED** Nhận online, đổi Crew tối đa một lần trước khi nhận, bằng chứng Crew cũ bị bỏ qua | **CURRENT_VERIFIED** unique filtered index chỉ bảo đảm một assignment `Status = Active`. Assignment có `TaskId`, Crew, status và endedAt | Index không bảo đảm một lượt chuyển, không ngăn accept/transfer đồng thời, và không tự loại evidence cũ sau transfer | Thêm lịch sử transfer hoặc transaction counter bất biến, dùng rowversion/ETag. Mọi submission/evidence phải khóa `AssignmentId` và kiểm current assignee khi admission | Không xóa assignment cũ vì cần audit. Cần backfill transfer count từ lịch sử nếu có. Unique index phải giữ nguyên sau migration | Hai lệnh transfer đồng thời, accept đua với transfer, A gửi offline sau chuyển, B nhận online và gửi đủ gói |
| **TARGET_CONFIRMED** Tự động trả kết quả Crew về đúng R17, không liên kết thủ công | **CURRENT_VERIFIED** unique `(ProjectId, OriginId)` ở submission, operation origin và nhiều bảng evidence link. Có `TaskId`, `SubmissionId`, `CaptureOriginId` | Nếu route theo GPS hoặc dùng lại origin sẽ vi phạm unique hoặc gắn nhầm report/case/point | Bắt buộc lưu `sourceResultId`, `pointId`, `caseId/reportId` khi có, `localDefectId` trước mapping và một origin cho mỗi thao tác. Route bằng identity, GPS chỉ kiểm chất lượng | Backfill hồ sơ cũ thiếu source identity cần trạng thái `UNRESOLVED`, không đoán bằng GPS | Replay cùng origin trả cùng receipt, origin khác nội dung bị từ chối, R17 có D1/D2 riêng, không gắn nhầm R18 |
| **TARGET_CONFIRMED** Mỗi lỗi khảo sát/đo có 3 ảnh, sửa có 3 trước và 3 sau | **CURRENT_VERIFIED** Evidence tables có khóa duy nhất theo file/purpose hoặc submission/capture origin, nhưng không thấy constraint đếm tối thiểu trong DB | Nếu chỉ sửa DTO, lệnh SQL hoặc sync cũ có thể ghi 0–2 ảnh và vẫn làm task đủ điều kiện | Giữ link ảnh append-only, thêm readiness/admission query hoặc bảng tổng hợp số lượng theo `DefectId + Round + Purpose`. Chỉ seal khi đạt 3/3. Không dùng count trên file trùng | Không thêm unique `(DefectId, Purpose)` vì sẽ cấm nhiều ảnh. Không xóa ảnh cũ. Backfill hồ sơ đã sealed thành `LEGACY_REVIEW` nếu thiếu số lượng | 2 ảnh bị từ chối, 3 ảnh đạt, ảnh trùng origin bị idempotent, 3 before và 3 after cùng round, không cho ảnh bổ sung sau seal |
| **TARGET_CONFIRMED** GPS điện thoại tối đa 60 m, ảnh NORMAL >60–120 cảnh báo, >120 không gửi | **CURRENT_VERIFIED** Reporter location có `Latitude`, `Longitude`, `AccuracyMeters`; GroundTruth có geography 4326 và location state. Một số location facts nằm JSON | Dữ liệu lat/lon ngoài miền, accuracy âm, SRID sai hoặc chỉ đổi ngưỡng ở FE sẽ tạo quyết định lệch. Không được ghép lỗi bằng GPS | Thêm validation miền tọa độ, accuracy `0..60` cho capture mới, lưu `distanceMeters`, `gpsAccuracyMeters`, `routeVersionId`, `locationDecision`. BE tính lại. Giữ các capture cũ immutable | Geography và precision đã có dữ liệu cũ. Không ép lại ảnh cũ bằng ngưỡng mới. Migration không được đổi SRID hoặc làm tròn tọa độ | 0, 60, 60.01 m accuracy, điểm ngoài đầu/cuối tuyến, ảnh 60/120/120.01 m. Kiểm cùng công thức trên BE và fixture Mobile |
| **TARGET_CONFIRMED** Thể tích chỉ tính từ dài × rộng × sâu, không nhận volume nhập tay | **CURRENT_VERIFIED** GroundTruth dùng `decimal(19,6)`, policy bounds dùng `decimal(20,6)` và unit check theo measurement type | Đổi đơn vị hoặc precision không thống nhất có thể overflow, làm tròn sai hoặc cho phép volume FE khác BE | Lưu ba kích thước nguyên bản, đơn vị chuẩn và volume BE tính lại bằng decimal đủ rộng. Nếu cần lưu volume snapshot, đánh dấu derived và kiểm hash/công thức | Không đổi precision trực tiếp khi đã có giá trị. Rà giá trị vượt miền và migration backfill theo batch | mm³, cm/m conversion, biên max, overflow, volume FE khác BE phải bị từ chối |
| **TARGET_CONFIRMED** Nộp trễ vẫn nhận, chỉ ghi trễ và giữ khóa tuyến | **CURRENT_VERIFIED** Deadline, task status, outbox và offline sync có các mốc nhận, hoàn tất, server received và một số cửa sổ cũ 24/72 giờ | Nếu dùng deadline để chặn insert hoặc giải phóng route sớm sẽ làm mất hồ sơ và cho giao song song | Tách `LateAt`/`LateReason` khỏi admission. Ghi trễ trong history, không reject payload hợp lệ. Route lock chỉ nhả sau đúng điều kiện hoàn tất | Không xóa hoặc sửa timestamp gốc. Rà các check `ExpiresAt`, sync window và notification riêng, không xóa đồng loạt các mốc 24 giờ | Nộp đúng hạn, muộn, mất mạng, retry, task cũ hết bảo hành nhưng đã giao. Kiểm vẫn nhận, vẫn khóa và không nhân đôi outbox |
| **TARGET_CONFIRMED** Lịch sử attempt/decision/evidence bất biến, rework tạo round mới | **CURRENT_VERIFIED** nhiều bảng có immutable triggers và FK `Restrict`, `RepairAttempt` có unique `(ProjectId, OriginId)` | Sửa trực tiếp D1 hoặc ảnh đã chốt sẽ bị trigger hoặc phá audit. Xóa package/defect có thể fail FK | Chỉ append round/attempt/decision/review. Dùng `Supersedes...` và `Previous...` đúng lineage. Không update/delete hồ sơ đã seal | Migration phải bảo toàn trigger, FK restrict và rowversion. Backfill không được ghi đè lịch sử | D1 đạt + D2 trả, tạo round 2, ảnh cũ immutable, replay origin, xóa parent bị từ chối |
| **TARGET_CONFIRMED** Khóa tuyến đến khi Supervisor xác nhận NORMAL | **CURRENT_VERIFIED** assignment index chỉ khóa một assignment/task, chưa chứng minh unique route lock | Hai task khác nhau trên cùng route vẫn có thể được tạo nếu service không có lock nguyên tử | Thêm route-work lock hoặc aggregate có unique `(ProjectId, RouteVersionId, ActiveLock)` và lịch sử giải phóng. Tạo task/dispatch/close trong transaction | Backfill các task đang mở thành lock duy nhất, xử lý xung đột trước migration. Không tự chọn một task thắng | Hai PM tạo đồng thời, survey trước repair, NORMAL đang rework, W31 mới mở tuyến, task cũ hết warranty vẫn giữ lock |

**Cổng quyết định trước migration**

1. Không thực hiện chỉnh entity hoặc constraint cho tới khi BE chốt source/mode/purpose matrix và thiết kế package nhiều lỗi.
2. Không dùng `DROP DATABASE` trên database dùng chung hoặc vận hành. Với database tạm, phải sao lưu, xác nhận đích disposable và thử phục hồi trước.
3. Migration phải additive, có backfill kiểm đếm, có đường đọc tương thích, có kiểm thử rollback hoặc phục hồi cô lập. Không sửa file migration đã áp dụng.
4. Các trường `ProjectId`, `RouteVersionId`, `DefectId`, `TaskId`, `AssignmentId`, `PolicyRevisionId`, `OriginId`, `PointId`, `Round`, `Purpose`, `SourceKind`, `TaskMode`, `Status`, `RowVersion`, `AccuracyMeters`, `DistanceMeters`, `VolumeM3` và mọi hash/checksum là trường ảnh hưởng trực tiếp tới tính đúng của nghiệp vụ. Mọi thay đổi kiểu, nullable, độ chính xác, unique hoặc FK phải được rà cùng DTO, trigger, query, outbox, Mobile sync và dữ liệu cũ.
5. Bản bàn giao hiện chưa chạy migration, SQL concurrency, live database, MinIO, thiết bị hoặc GPS thực địa. Các đề xuất trên chưa phải bằng chứng tính năng đã triển khai.

### Bảng trường DB có nguy cơ làm hỏng nghiệp vụ khi chỉnh sửa

Bảng này là cổng rà soát trước khi BE đổi entity, migration, index hoặc trigger. Không sửa trực tiếp dữ liệu lịch sử để làm cho ca mới chạy được.

| Nhóm trường | Trường/khóa cần giữ | Lỗi có thể phát sinh | Cách thay đổi an toàn |
|---|---|---|---|
| Định danh và lineage | `ProjectId`, `RouteVersionId`, `TaskId`, `AssignmentId`, `DefectId`, `PointId`, `CaseId`, `ReportId`, `SourceResultId`, `ResultId` | FK lỗi, gắn nhầm lỗi vào R17, mất truy nguồn hoặc đọc nhầm tuyến | Giữ bất biến sau khi ghi. Backfill phải có mapping và trạng thái `UNRESOLVED` khi thiếu nguồn; không suy đoán bằng GPS |
| Idempotency/origin | `OriginId`, `SubmissionId`, `CaptureOriginId`, `ClientResultId`, `EvidenceId`, `FileId` | Retry bị unique violation hoặc cùng bằng chứng bị cộng hai lần | Unique theo đúng phạm vi project/task/round. Replay cùng payload trả receipt cũ; origin khác nội dung bị từ chối |
| Policy pin | `PolicyRevisionId`, `DefectTypeCode`, `Version`, `PublishedAt`, `RevokedAt`, `Status` | Task cũ dùng nhầm policy mới, thiếu 1/6 loại, publish trùng hoặc sửa đè lịch sử | Header revision + 6 rule rows, unique `(PolicyRevisionId, DefectTypeCode)`, publish atomic. Task/assignment/authorization/bundle lưu revision bất biến |
| Phân loại task | `TaskMode`, `SourceKind`, `Purpose`, `SurveyId`, `RepairPackageId`, `RepairItemId`, `DefectId` | Check constraint/factory chặn khảo sát 0 lỗi, lỗi mới Fast Track hoặc gói NORMAL nhiều lỗi | Chốt matrix tổ hợp hợp lệ trước migration. Nới có điều kiện, không bỏ check toàn bộ. Tách task cấp tuyến khỏi dòng lỗi |
| Giao và đổi Crew | `AssignedCrewId`, `AssignmentId`, `TransferCount`, `AcceptedAt`, `EndedAt`, `RowVersion`, `Status` | Đổi quá một lần, đổi sau khi nhận, A vẫn nộp được sau khi bị thay, accept đua với transfer | Transaction + rowversion/ETag + lịch sử transfer bất biến. Evidence chỉ nhận assignment hiện hành. Không xóa assignment cũ |
| Khóa tuyến | `ProjectId`, `RouteVersionId`, `ActiveLock`, `LockStatus`, `ReleasedAt` | Hai PM giao song song, khảo sát và sửa chồng nhau, mở tuyến sớm khi còn NORMAL | Unique lock theo project/route và transaction ghi giao/đóng. Chỉ W31 mới giải phóng NORMAL; task trễ vẫn giữ khóa |
| GPS và hình học | `Latitude`, `Longitude`, `AccuracyMeters`, `DistanceMeters`, `SRID`, `RouteVersionId`, `LocationDecision` | Sai SRID, accuracy âm hoặc >60 m, BE/Mobile tính khác, ảnh bị ghép nhầm lỗi | Kiểm miền ở BE, chuẩn SRID 4326, lưu tọa độ và accuracy gốc, BE tính lại distance/route decision. Không làm tròn tọa độ lịch sử |
| Số đo và thể tích | `LengthMm`, `WidthMm`, `DepthMm`, `VolumeM3`, `Unit`, `FormulaVersion`, `Checklist` | Overflow, sai đơn vị, volume FE khác BE, nhập volume tay làm sai policy | Lưu ba số đo nguyên bản + đơn vị chuẩn. BE tính `V = L×W×D/1e9`; volume là derived snapshot có formula version, không nhận volume nhập tay |
| Ảnh và vòng sửa | `DefectId`, `Round`, `AttemptId`, `Purpose`, `Sequence`, `CapturedAt`, `SealedAt` | Thiếu 3 ảnh, cấm nhầm nhiều ảnh, thêm ảnh sau seal, trộn before/after giữa vòng | Append-only. Readiness kiểm 3 ảnh khảo sát/đo, 3 before + 3 after khi sửa. Không tạo unique chỉ theo `(DefectId, Purpose)` |
| Trễ hạn và đồng bộ | `DueAt`, `ExpiresAt`, `LateAt`, `LateReason`, `SubmittedAt`, `ReceivedAt`, `SyncStatus` | Dùng deadline để reject hồ sơ, giải phóng tuyến sớm hoặc xóa outbox retry | Nộp trễ vẫn nhận; ghi `LateAt`/`LateReason` trong history. Tách hạn nhiệm vụ, policy, bảo hành và cửa sổ kỹ thuật đồng bộ |
| Trạng thái và audit | `Status`, `Decision`, `ReviewedAt`, `ReviewedBy`, `RowVersion`, `CreatedAt`, `UpdatedAt` | Nhảy trạng thái, duyệt thiếu toàn gói, sửa/xóa mất bằng chứng, timezone sai | State transition ở service + DB guard. Timestamp UTC, append-only cho attempt/decision/evidence/policy. Rework tạo round mới |
| Severity/status của lỗi | `Defect.Severity`, `Defect.Status`, các check constraint miền enum | Đổi enum hoặc cho null/giá trị mới làm migration fail, FE hiểu sai mức độ và query lọc sai | Giữ mã enum hiện hành, thêm mã qua versioned contract và migration có backfill. Severity chỉ phục vụ ưu tiên/lọc, không thay điều kiện Fast Track |
| Phiên khảo sát và file | `SessionCode`, `ProjectId + RoadSectionVersionId`, `FileScopes.FileId` | Tạo chuyến hoặc upload retry bị unique violation, hoặc file bị gắn hai scope | Idempotency theo session/task/origin. Không đổi unique hiện hành nếu chưa xử lý duplicate. File scope append-only và audit owner/project |
| Hình học tuyến | `Geometry`, `SRID`, `CrsProfileRevisionId`, `RouteVersionId` | Đổi SRID hoặc làm tròn hình học làm sai khoảng cách 60 m, đầu tuyến và khóa tuyến | Giữ geometry gốc, tạo route version mới khi chỉnh tuyến, kiểm SRID 4326 cho GPS và UTM cho hình học kỹ thuật. Không update geometry đã pin vào task |
| Đồng hồ deadline | `Kind`, `TargetId`, `OriginAt`, `OriginalDueAt`, `CurrentDueAt`, `CompletedAt`, `AcknowledgedAt` | Unique `(Kind, TargetId)` hoặc check thời gian làm nộp trễ bị từ chối, giải phóng tuyến sai | Tách admission khỏi late history. Không xóa mốc cũ, không dùng cộng 24/72 giờ cho Fast Track. Tạo clock mới chỉ cho round hợp lệ |
| JSON, enum và precision | JSON location facts, checklist, error code, enum `SourceKind/TaskMode/Purpose` | Code cũ đọc không được, migration fail vì giá trị lạ, null/unknown bị coi là đạt | Version schema, giữ field cũ trong giai đoạn chuyển tiếp, backfill theo batch, từ chối unknown thay vì mặc định `false/0` |

**Trình tự migration bắt buộc** · (1) kiểm orphan, duplicate, null, miền tọa độ, SRID, precision và giá trị enum; (2) thêm cột/index/trạng thái mới theo hướng nullable hoặc shadow; (3) backfill có đếm trước/sau và log lỗi; (4) chuyển đọc/ghi theo feature flag hoặc versioned contract; (5) kiểm thử rollback/restore ở database cô lập; (6) chỉ sau khi dữ liệu sạch mới siết `NOT NULL`, `CHECK`, `UNIQUE` hoặc `FK`. Không drop database, không sửa migration đã áp dụng, không xóa trigger immutable để vượt lỗi.
