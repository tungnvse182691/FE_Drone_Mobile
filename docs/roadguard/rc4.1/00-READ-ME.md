> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# RoadGuard · Bàn giao RC4 ngày 14/12/2026

**Có thể bắt đầu chia việc theo cụm chức năng.** Quyết định nghiệp vụ mới nhất là căn cứ để soạn báo cáo và thiết kế. Các đường dẫn, DTO mới và mã lỗi là hợp đồng đề xuất. Chỉ bật tích hợp thật sau khi BE thông báo đúng nhóm đã triển khai và QA đã kiểm quyền, dữ liệu, lỗi và gửi lại.

| Nhóm | Đọc trước | Việc đầu tiên |
|---|---|---|
| Web | [Lệnh Codex](WEB/CODEX-START.md) · [OpenAPI](WEB/openapi.yaml) · [Luồng](WEB/ui-flow.yaml) · [Ca kiểm](WEB/test-cases.json) | Cập nhật đúng một khối trong AGENTS.md hiện hữu. Tra 10 tag, 42 thao tác, 13 màn hình PM và Supervisor. |
| Mobile | [Lệnh Codex](MOBILE/CODEX-START.md) · [OpenAPI](MOBILE/openapi.yaml) · [Luồng](MOBILE/ui-flow.yaml) · [Ca kiểm](MOBILE/test-cases.json) | Giữ quy tắc repo và chữ ký. Tra 7 tag, 32 thao tác M và một API nhật ký đã ký, 19 màn hình Crew, Reporter và Operator. |
| BE | [Đặc tả và thứ tự triển khai](01-BE-SPEC.md) · [API hiện hành](REFERENCE/API-INDEX.md) · [OpenAPI hiện hành](REFERENCE/openapi.be-355e70da.yaml) | Chốt từng cụm với hai FE, ưu tiên khóa, phiên bản, nguồn ảnh, đối soát và quyền. Công bố danh sách thao tác hỗ trợ sau từng đợt. |
| Người viết RP | [Hướng dẫn RP1–RP7](04-DOCS.md) | Dùng đúng các bản từ thư mục tải về. Sửa yêu cầu, quy tắc và ca kiểm trước. Chỉ ghi kết quả đã chạy khi có minh chứng. |
| Trưởng nhóm và QA | [Kết quả rà soát](06-REVIEW.md) · [49 kịch bản](05-ACCEPTANCE.json) · [Chạy lại kiểm tra](verify.py) | A01, A18, A40, A41 và A48 là ca xuyên nhóm nên thử sớm. |

## Giao việc song song

1. Phát đúng ZIP Web hoặc Mobile. Dán đoạn lệnh trong CODEX-START.md vào Codex của repo tương ứng. Gói FE gồm bốn tệp, không cài đè AGENTS.md. Bản đầy đủ dành cho BE, docs và QA. Bản REFERENCE dùng để tra cứu 347 thao tác BE hiện tại theo 14 nhóm, có cả API quản trị và nội bộ.
2. Hai FE có thể dựng luồng và test trong môi trường cách ly. Mỗi operationId đi từ OpenAPI tới màn hình, vai trò, điều kiện và ca kiểm. Không gọi URL minh họa. Không gửi ví dụ hoặc dữ liệu test cho hệ thống thật. Trong lúc chờ BE, ghi rõ chức năng nào chỉ được kiểm bằng fixture.
3. BE giữ một định nghĩa cho từng tổ hợp phương thức và đường dẫn. Hai cặp W18/M02 và W33/M16 dùng phân quyền theo phiên. Không gộp hai tài liệu OpenAPI bằng cách ghi đè đường dẫn. Giữ API đang dùng ngoài phạm vi đợt này. Khi đổi wire, cập nhật cả OpenAPI, luồng, ví dụ và test liên quan cùng phiên bản.
4. QA lấy ID, ETag, biên nhận và thời điểm từ từng bước chạy thật. Bản ghi test cần commit, vai trò, đầu vào, kết quả mong đợi, thực tế và bằng chứng. Đối chiếu lại trên ứng dụng sau đăng nhập hoặc mất mạng. Không tính số ví dụ hay kịch bản là số test đã đạt.

## Các mốc chốt



**NORMAL đã giao trong hạn bảo hành phải hoàn tất.** Lúc giao lần đầu, W28 kiểm từng đoạn và lưu căn cứ. Chỉ phê duyệt phương án chưa phải giao việc. Nếu đã hết bảo hành trước lần giao đầu thì không tạo việc, không chiếm tuyến. Với gói hợp lệ, không kiểm lại điều kiện cấp mới khi Crew nhận, tải gói, tiếp tục, nộp muộn, xác minh, làm lại hoặc khi hai cấp duyệt. Giữ nguyên phiên bản chính sách. Không tự gia hạn quyền sửa nhanh mới trên đoạn hết bảo hành. PM bị khóa tạo, chỉnh hoặc phát hành policy revision mới khi còn nhiệm vụ Crew có thể dùng revision hiện hành, kể cả chờ đồng bộ; chỉ mở khóa sau khi các nhiệm vụ đó đã đóng.

| Mốc | Điều kiện và kết quả quan sát được |
|---|---|
| Giao | Một Crew, một gói, một khóa tuyến. Chỉ chuyển một lần khi chưa nhận, kể cả A đã từ chối. PM xác nhận liên hệ một lần. B chỉ có nút nhận. |
| Thực hiện | Nhận online, sau đó có thể offline. Thu nhận từng dòng dù trễ. M07 trả biên nhận riêng. M08 khôi phục bằng assignmentId, round, batchId, clientResultId và resultId. Giữ khóa sau khi nhận đủ các dòng riêng lẻ. |
| Nộp đủ | M09 đóng chuyến khảo sát, đo hoặc FIELD đủ điều kiện. M10 nộp NORMAL, chỉ mở quyền chấm cho PM. M10 không mở tuyến. |
| Trả D2 | W30 ghi lý do. Nếu cần, đặt hạn vòng mới một lần. Giữ D1 đã đạt. M08 → M05 → M07 → M10 dùng cùng phân công và vòng mới. Không sửa ảnh đã chốt, không tạo chuyến cạnh tranh. |
| Hoàn tất | W29 đọc lại. PM chấm đủ, Supervisor xác nhận W31 một lần. Lặp lại cùng lệnh không được nhả khóa của nhiệm vụ sau. Kiểm A18, A29, A34 và A41. |

**Hai tình huống dễ nhầm.** Trước thi công, Supervisor trả một dòng thì trả toàn bộ phiên bản phương án. Sau khi Crew nộp đủ, PM trả riêng dòng thi công chưa đạt. Fast Track xét từng lỗi và PM duyệt từng dòng ngay khi đồng bộ đủ. Supervisor chỉ đọc dòng đã được PM duyệt kể cả tuyến không có NORMAL. Nếu cần thi công lại, giữ nguyên mã lỗi, chuyển về kho NORMAL cho đợt sau.

**Ảnh mờ và truy nguồn.** Không thay bộ đã chốt. Đề xuất xác minh ở vòng mới trong cùng gói NORMAL. Khi chuyến đã đóng, PM mở FIELD khi tuyến rảnh. Với nguồn Reporter, dùng caseId + reportId + pointId. Với kết quả Crew độc lập, dùng sourceResultId + pointId. Không dựng báo cáo giả. Crew chỉ gửi verificationTargetId được cấp. Không dùng GPS để tự ghép. 

## Truy vết và giới hạn

**TARGET_CONFIRMED** là quyết định nghiệp vụ đã chốt. **PROPOSED** là cách biểu diễn hợp đồng và giao diện cho đội triển khai. **CURRENT_VERIFIED** chỉ áp dụng cho dữ liệu đọc được hoặc phép kiểm đã chạy. Hiện trạng mã nguồn khác với trạng thái trên môi trường triển khai.

Các hình, tài liệu Word/Excel/PDF và repo của nhóm vẫn giữ nguyên. Trong gói này không có lệnh thực thi thay đổi mã dự án, cơ sở dữ liệu hoặc máy chủ.


## Cảnh báo DB trước khi giao BE

Trước khi sửa BE, đọc mục 7 trong [đặc tả BE](01-BE-SPEC.md). Hiện entity đang có các ràng buộc một lỗi cho `FieldInspectionTask` và `RepairPackage`, trong khi nghiệp vụ yêu cầu khảo sát 0 lỗi, gói NORMAL nhiều lỗi và chính sách đủ sáu mã. `RepairPolicyRevision` cũng đang biểu diễn một loại lỗi mỗi revision. Đây là rủi ro migration bắt buộc xử lý bằng thiết kế additive, backfill và test cô lập. Không dùng `DROP DATABASE` trên database dùng chung hoặc vận hành.
