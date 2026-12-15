# Mobile · Tổ chức màn hình và API

Dùng [chỉ mục API](API-INDEX.md) để tra từng lệnh và [UI flow](ui-flow.yaml) để nối màn hình. Ba vai trò giữ phiên và bộ nhớ đệm riêng.

| Cụm màn hình | Khi gọi API | Cách hiển thị và điều kiện |
| --- | --- | --- |
| Crew · Hộp việc và nhận | M01 danh sách, M02 chi tiết, M03 nhận, M04 từ chối nếu quyền cho phép | Nhận online. B chỉ có nút Nhận. Nếu mất phản hồi khi nhận, đọc M02. Thu hồi phân công thì dừng đồng bộ của phân công cũ. |
| Crew · Tải gói và vào hiện trường | M05 ngay sau M03 và khi có vòng mới, M06 tải ảnh theo quyền | Lưu khóa người dùng, projectId, taskId, assignmentId và round. Tải chính sách ghim, khóa nguồn, hình học tuyến, phương án và ảnh. Chỉ mở làm offline khi đủ nội dung. |
| Crew · Báo lỗi, đo, chụp | Dùng dữ liệu cục bộ trong M05. M07 sau khi ảnh và nguồn đã sẵn sàng | Tạo draft theo từng lỗi. Hiện bộ đếm cho từng bộ ảnh. Mở nộp khi đủ 3 ảnh hợp lệ và dừng thêm ở ảnh thứ 5. Cho xem lại và thay ảnh mờ trước khi nộp. Chụp trước/sau theo loại công việc. Fast Track tính thể tích tự động, giữ giờ ký và tọa độ trước. |
| Crew · Đăng ký nguồn, tải ảnh | Khi online gửi nguồn ký qua `be_post_projects_projectId_offline_sync`, M31 xác nhận nguồn, M30 mở upload, M26 lấy URL, M27 hoàn tất, M28 đọc phiên, M29 kiểm tệp | Lưu admission, ID tệp, checksum và ETag từng phần. M29 kiểm trạng thái tệp trước M07. Gửi cookie/Bearer cho API RoadGuard theo phiên, client storage chỉ dùng URL ký. |
| Crew · Đồng bộ và nộp | M07 gửi lô, M08 đọc receipt/hạn/pending, M09 kết thúc khảo sát hoặc đo, M10 chốt NORMAL | Hàng chờ giữ từng clientResultId. Pending khác biên nhận. NORMAL chỉ dùng requiredResultIds của M08 vòng hiện hành. Sau submit màn vòng chỉ đọc. |
| Reporter · Camera, tệp, gửi phản ánh | M20–M24 tải tệp. M11 tạo. M12 xem và lấy ETag. M14 bổ sung theo yêu cầu | Chốt GPS từ ảnh đầu. Khóa thứ tự ảnh khi upload. Thêm lỗi phản ánh tạo nháp và Report mới. M14 đi đúng reportId đang có yêu cầu bổ sung. |
| Reporter · Tiến độ | M12 và M13 khi mở chi tiết hoặc làm mới sau thông báo | Hiển thị tiến độ BE đã công bố cho Report đang xem. Ảnh Crew đã sync hoặc trạng thái nhiệm vụ chưa phải tín hiệu của màn này. |
| Operator · Nhiệm vụ Drone · mock | M15/M16 danh sách/chi tiết, M32 thiết bị, M17 nhận hoặc từ chối, M19 độ phủ | Nhận một lần cho toàn chuyến. Dẫn đường tới phần tuyến được giao. Hiện chặng, dải, lỗi GPS và khoảng thiếu theo dữ liệu BE. |
| Operator · Video Drone · mock | M25 mở upload, M26–M29 tải và xác minh, M18 gắn đúng legId, M19 đọc lại | Tách tiến độ byte khỏi độ phủ. Gắn clip theo ETag nhiệm vụ. Giữ clip tốt và chỉ quay bù phần được yêu cầu. |

## Offline, ảnh và chốt NORMAL

1. Lưu snapshot, device, assignment, revision và time anchor đúng gói. Dùng khóa lưu tách theo tài khoản và vòng. Giữ metadata và ảnh khi khởi động lại. Phiên upload ảnh offline dùng M30 sau khi đăng ký nguồn. M25 dùng cho luồng tệp chung, chẳng hạn Drone.
2. Khi kiểm tra GPS NORMAL sau sửa, đo theo `defectId` đã chọn. Cho chụp khi ngoài vòng để giữ dữ liệu nháp và hướng dẫn kiểm vị trí. Trên 120 m khóa nút nộp. Tách cảnh báo trễ và cảnh báo GPS.
3. M07 NORMAL cần `round, defectId, before, after`. Xác minh lại NORMAL dùng `kind=VERIFICATION, round, verificationTargetId, before` và `clientResultId`. Xác minh FIELD có `outcome`. Không gửi cả `round` và `outcome` trong một mục xác minh. Với NORMAL, `verificationTargetId` lấy từ `pointId` M05.
4. Dùng M08 đọc cả `pendingDefectIds` và `pendingVerificationTargetIds`. Hết pending thì nộp đúng `requiredResultIds` qua M10 cùng ETag của vòng. Không cộng ID Fast Track, kết quả phát sinh hoặc dòng đã đạt ở vòng trước. Đồng bộ xong các mục phát sinh còn chờ trước khi chốt vì BE khóa dòng mới sau SUBMITTED. Khi M08 có vòng mới, tải M05 của vòng đó, không gọi M03 lại.
5. Mất phản hồi thì đọc M08 theo round/batchId. Retry nguyên lệnh với cùng khóa. Lô chứa riêng dòng còn RETRY có batchId và khóa mới, giữ clientResultId của dòng. `photo_set_incomplete` kiểm đủ 3–5 ảnh trong từng bộ, `file_not_ready` kiểm tệp, `assignment_revoked` dừng gửi, `policy_mismatch` kiểm gói đã ghim, `normal_photo_outside` giữ nháp và kiểm vị trí. `timing.finishedAt` và `workLate` có thể null nếu thiếu mốc xác minh.

## Điểm nối gợi ý trong mã Mobile

Ở ảnh chụp mã Mobile tại `58ad3b9`, `src/api/crewApi.ts` còn luồng thi công theo hạng mục. Thêm adapter CrewTask cho nhóm nhiệm vụ mới, chọn theo dữ liệu BE để một kết quả chỉ qua một adapter. Rà `reporterApi.ts` khi nối tiến độ đã công bố. Với Drone, bắt đầu từ `app/(drone)/requests.tsx`, `request-detail.tsx`, `upload.tsx`, `sync.tsx` và `src/api/droneDatasetWorkflow.ts`. Gắn B6 bằng mock cho đến khi bộ BE được xác nhận.

## B6 · Giao bay tuyến dài và hiển thị hai mép đường

1. Operator mở hộp việc bằng **M15** `GET /api/v1/me/drone-missions`. Từ dòng đã chọn, truyền `projectId` và `missionId` vào **M16** `GET /api/v1/projects/{projectId}/drone-missions/{missionId}`. Dùng `route.centerline`, `route.sections[]`, `route.geometryVersion` và `legs[]` từ snapshot. Giữ đúng phạm vi đã giao khi dữ liệu tuyến trên Web thay đổi.
2. Tạo một thẻ theo từng `legId` với khoảng `fromM–toM` và dải. Nhiệm vụ tuyến 9 km cho một dải có ba thẻ. Chặng có thể qua mốc đổi bề rộng. Khi chọn chặng, làm nổi đúng khoảng `fromM–toM` trên cả hai mép. Đổi kiểu nét trên hai đường hiện có tại khoảng được chọn, giữ mặt đường rỗng và hai đầu mở. Quy tắc dịch mép giống Web.
3. Nút dẫn đường đưa tới tuyến hoặc chặng được giao. Có thể lấy một điểm trên tim tại `fromM` của chặng đang chọn để mở bản đồ. Điểm này dùng cho UI, M16 và M18 không cần trường điểm tiếp cận.
4. Upload và xác minh tệp qua M25–M29. Từ đúng thẻ chặng, gọi **M18** `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/legs/{legId}/clips` sau khi tệp sẵn sàng. Body dùng `videoFileId`, `geometryVersion` từ M16, và thông tin telemetry/thay clip nếu có. Dùng ETag nhiệm vụ hiện hành. Mỗi chặng có một clip hiện hành. Đọc M19 để hiển thị tiến độ kiểm tra, độ phủ và khoảng còn thiếu.

Ca `H-M05` dùng cùng tuyến với Web. Chọn chặng 2 để thấy hai mép được làm nổi từ 3.000–6.000 m, đoạn rộng 4 m đổi sang 5 m tại 3.400 m. Nộp clip vào đúng `legId` của chặng 2. Sau phản hồi 202, hai chặng còn lại vẫn cần clip và độ phủ toàn tuyến chưa hoàn tất. Lặp luồng tải và nộp cho hai chặng còn lại, đọc ETag mới giữa các lần gắn.

Dùng fixture M15, M16 và M18 trong [OpenAPI](openapi.yaml), luồng `mission` và `leg` trong [UI flow](ui-flow.yaml), và [quy tắc vẽ chung](../SHARED-RULES.md#5-b6--giao-bay-tuyến-dài-và-hiển-thị-hai-mép-đường).
