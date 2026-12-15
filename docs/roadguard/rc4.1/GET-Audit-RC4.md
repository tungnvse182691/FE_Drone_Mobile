# RoadGuard · Đối chiếu GET cho Web và Mobile

14/12/2026 · Nhánh `anh` tại `add85b31` cùng thay đổi B0 local. Tham chiếu BE `355e70da` và [bộ RC4](00-READ-ME.md). Báo cáo độc lập, không thay đổi bộ ZIP hoặc mã nguồn.

## Kết luận

Đối chiếu tĩnh 160 GET của controller với REFERENCE khớp cả 160 đường dẫn. Web có 23 GET, Mobile có 15 GET. Hai cặp W18/M02 và W33/M16 chung đường dẫn, khác vai trò. Tổng cộng 36 đường dẫn, 6 trùng hiện tại và 30 chưa có đúng đường dẫn đích. Các route RC4 mới là đề xuất. Trùng đường dẫn chưa chứng minh tương thích dữ liệu, phân quyền hay hoạt động trên server.

Cả 38 mã GET xuất hiện trong 32 màn hình của hai ui-flow. Kiểm tra verify.py đạt 896 ví dụ, 49 kịch bản, 10 mẫu GPS, 9 mẫu thể tích và 10 request sai bị loại. Đây là kiểm tra tài liệu và mẫu. Chưa chạy Web, Mobile, HTTP hay server trong lần rà này.

## Các điểm cần chốt trước khi giao tích hợp

| Luồng | Vấn đề khi chỉ dùng hợp đồng RC4 | Đề xuất và ca nghiệm thu |
|---|---|---|
| PM mở lại chính sách | W02 trả bản hiện hành nhưng thiếu ID nháp. W04 cần draftId, W06 cần revisionId. GET cũ theo từng loại. | W02 trả nháp gần nhất được phép mở và trạng thái khóa chỉnh sửa riêng với ready. Nếu cần chọn nhiều bản, bổ sung danh sách có phân trang theo dự án. Đăng nhập lại trên máy khác vẫn mở đúng nháp và xem đúng bản đã giao. |
| PM chưa thiết lập chính sách | W02 mô tả 200 ready=false nhưng cũng có ví dụ 409 policy_incomplete. | Thống nhất GET 200 kèm missingCodes, current=null khi chưa sẵn sàng. Lệnh tạo/giao kiểm lại và trả lỗi nghiệp vụ nếu thiếu. Không coi lỗi mạng là thiếu chính sách. |
| Chọn tuyến | W39, W14, W17 và W40 cần routeId. work-package trả roadSectionId và currentVersionId. | Chốt ánh xạ định danh ổn định. Nếu nhiều đoạn tạo một tuyến, trả routes[] từ work-package hoặc thêm danh sách tuyến. Thử hai tuyến nhiều đoạn khác bề rộng. |
| Kho lỗi → ảnh | W14 trả photoFileIds và sourceIds rời. Ví dụ một ảnh và hai nguồn. W35 cần đúng cặp. | Dùng evidenceRefs[] gồm sourceId, fileId theo mẫu W26. Kiểm tra quyền từng cặp. Không ghép theo vị trí mảng hoặc thử mọi tổ hợp. |
| Crew NORMAL → giám sát | W17/W18 không khai báo packageId để mở W29. W24 có packageId và vẫn là lối vào qua kế hoạch. | Trả packageId khi là NORMAL. Thử mở từ danh sách nhiệm vụ mà không có dữ liệu lưu ở máy. |
| Operator → chuyến | M15 theo tài khoản thiếu projectId trong items. M16 cần projectId và missionId. | Trả projectId trên từng dòng M15 và sửa guard điều hướng. Thử một Operator có hai dự án. |
| Reporter mở lại | M12/M13 cần reportId. Bộ Mobile tập trung vào màn theo dõi, chưa nối danh sách có sẵn. | Dùng GET /api/v1/reports → items[].id → M12 và M13. Theo nextCursor và kiểm tài khoản khác không đọc được. |

## Thứ tự BE đề xuất

1. Đồng bộ thông tin B0 cho FE. GET danh mục hoạt động cho PM và Supervisor, GET admin giữ lịch sử theo quyền. Ẩn thao tác ghi vì POST/PUT bị từ chối 403. Kiểm đủ sáu mã hoạt động ở môi trường tích hợp trước khi thử phát hành. Thiếu mã trả 409 catalog_mismatch. Không tự seed hay thay dữ liệu lịch sử.
2. Chốt B1 cho W02/W04/W06 và W03/W05. Một bản dự án đủ sáu quy tắc. Ghim khi giao, khóa thay đổi khi còn việc có thể dùng kể cả chờ đồng bộ. Bỏ trần 24 giờ Fast Track. Kiểm ba kích thước, thể tích tính lại và checklist ổ gà. Thử A03, A26, A42 cùng 9 mẫu thể tích. Kiểm cuộc đua giao và phát hành ở B2.
3. B2 → B3 cho phân công và đồng bộ. B4, B6 chuẩn bị độc lập, nối kết quả khi có nguồn. B5 cần B2–B4. Các thay đổi API, schema và quyền mới chờ chốt theo từng gói.

## Đối chiếu theo màn hình

“Có” chỉ xác nhận đường dẫn trong mã BE. “Đích” là đường dẫn RC4 chưa xuất hiện trong controller. Các gợi ý tái dùng cần so sánh quyền, truy vấn, DTO và ETag trước khi nối thật.

### WEB

| Mã | Màn hình · vai trò | GET và tham số bắt buộc | BE | Hướng xử lý |
|---|---|---|---|---|
| W01 | policy · PM, Supervisor | `/api/v1/catalog/defect-types` | Có | B0 đã sửa quyền PM và Supervisor. Chỉ trả mã active thuộc bộ sáu. Thiếu mã thì cấm phát hành. |
| W02 | policy, dispatch, planDetail · PM | `/api/v1/projects/{projectId}/fast-track-policies/current` | Đích | B1 · repair-policies cũ trả từng loại. Cần readiness, bản hiện hành, nháp có thể mở lại và trạng thái khóa. |
| W04 | policy · PM | `/api/v1/projects/{projectId}/fast-track-policies/drafts/{draftId}` | Đích | B1 · đọc đúng nháp sáu dòng và trả ETag dùng khi phát hành. Không tái dùng nháp từng loại. |
| W06 | policy, review · PM, Supervisor | `/api/v1/projects/{projectId}/fast-track-policies/revisions/{revisionId}` | Đích | B1 · đọc bản đã ghim. Cần phân quyền Supervisor khi xem hồ sơ, không cho ghi. |
| W07 | routing · Supervisor | `/api/v1/cases/{caseId}/routing?reportId={reportId}` | Đích | B4 · có routing-candidates và routing-decisions. Cần dữ liệu đúng reportId, hình học và phiên đánh giá. |
| W10 | verify · PM | `/api/v1/cases/{caseId}/verification` | Đích | B4 · trả kết quả đúng Case và nguồn, kể cả kết quả xác minh lại. |
| W12 | inboxAI · PM | `/api/v1/projects/{projectId}/ai-candidates?missionId={missionId}` | Đích | B4/B6 · ai-jobs/{jobId}/detections đã có. Phải chọn đúng lần xử lý còn hiệu lực theo missionId. |
| W14 | map · PM, Supervisor | `/api/v1/projects/{projectId}/defects/worklist?routeId={routeId}` | Đích | B4 · defects hiện lọc theo đoạn. Cần kho theo tuyến, ETag toàn tập và cặp ảnh–nguồn. |
| W16 | map · PM, Supervisor | `/api/v1/projects/{projectId}/routes/{routeId}/density?from={from}&to={to}` | Đích | B4 · thống kê tổng hợp cũ không thay thế điểm mật độ theo tuyến, khoảng ngày và lỗi phân biệt. |
| W17 | dispatch, jobs, planDetail · PM, Supervisor | `/api/v1/projects/{projectId}/crew-tasks?routeId={routeId}` | Đích | B2 · field-inspection-tasks chưa tương đương khóa tuyến. Trả heldByTaskId cả khi trang rỗng. |
| W18 | dispatch, jobs · PM, Supervisor | `/api/v1/projects/{projectId}/crew-tasks/{taskId}` | Đích | B2 · chung M02. Lịch sử điều phối và quyền của PM/Supervisor. Thêm packageId cho NORMAL. |
| W22 | review · PM, Supervisor | `/api/v1/projects/{projectId}/results?taskId={taskId}` | Đích | B3 · có field-observations. Cần kết quả từng dòng gắn revisionId và cờ canReview đúng vai trò. |
| W24 | plans · PM, Supervisor | `/api/v1/projects/{projectId}/repair-packages/submissions` | Đích | B5 · danh sách repair-packages cũ chưa xác định planRevisionId và trạng thái trình. |
| W26 | planDetail · PM, Supervisor | `/api/v1/projects/{projectId}/repair-packages/{packageId}` | Đích | B5 · tổng hợp phương án, vị trí, nguồn, lịch sử nhận xét. Tách Fast Track chỉ xem. |
| W29 | acceptance · PM, Supervisor | `/api/v1/projects/{projectId}/repair-packages/{packageId}/execution` | Đích | B5 · tiến độ từng vòng NORMAL, quyền duyệt khi toàn bộ gói đã nộp, thông tin trễ và nhả tuyến. |
| W33 | coverage · PM | `/api/v1/projects/{projectId}/drone-missions/{missionId}` | Đích | B6 · chung M16. PM xem độ phủ, chặng thiếu và kết quả AI. |
| W35 | inboxAI, map, review, planDetail, acceptance · PM, Supervisor | `/api/v1/projects/{projectId}/evidence/{fileId}?sourceId={sourceId}` | Đích | B3/B4/B5 · đọc đúng cặp fileId và sourceId, kiểm quyền mỗi lần cấp lại. Không suy ra quyền từ files. |
| W36 | routing · Supervisor | `/api/v1/routing-inbox` | Đích | B4 · có cases. Cần hàng chờ theo từng Report, trạng thái và phiên cho Sup. |
| W37 | verify · PM | `/api/v1/projects/{projectId}/verification-inbox` | Đích | B4 · hàng chờ PM theo dự án, kết quả về đúng Case và điểm cần xác minh. |
| W38 | flights · PM | `/api/v1/projects/{projectId}/drone-missions` | Đích | B6 · có survey-tasks theo dự án. Cần nhiệm vụ nhiều chặng và phiên clip hiện hành. |
| W39 | map, dispatch, flights · PM, Supervisor | `/api/v1/projects/{projectId}/routes/{routeId}` | Đích | B2/B4/B6 · work-package có roadSectionId. Chốt nguồn routeId trước khi đọc tim tuyến và bảo hành. |
| W40 | dispatch, jobs, planDetail, flights · PM | `/api/v1/projects/{projectId}/assignees?routeId={routeId}&role={role}` | Đích | B2/B6 · members/eligible không bảo đảm đủ điều kiện giao trên tuyến. Kiểm lại khi ghi. |
| W41 | routing · Supervisor | `/api/v1/cases/{caseId}/reports/{reportId}/files/{fileId}` | Đích | B4 · trước điều phối. API evidence cũ dùng evidenceId, không đồng nhất với fileId. |

### MOBILE

| Mã | Màn hình · vai trò | GET và tham số bắt buộc | BE | Hướng xử lý |
|---|---|---|---|---|
| M01 | tasks · Crew | `/api/v1/me/crew-tasks` | Đích | B2 · có me/inspection-tasks. Cần assignmentId, quyền và phiên chính sách khi mở lại. |
| M02 | task · Crew | `/api/v1/projects/{projectId}/crew-tasks/{taskId}` | Đích | B2 · chung W18. Chỉ Crew đúng phân công, sau chuyển B chỉ nhận. |
| M05 | bundle · Crew | `/api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId={assignmentId}` | Đích | B2/B3 · tải gói sau khi nhận online, đúng assignmentId và bản chính sách đã ghim. Không lấy W02 thay thế. |
| M06 | bundle · Crew | `/api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}` | Đích | B2/B3 · ảnh đúng việc, có checksum và hết hạn. Kiểm phân công trước khi cung cấp. |
| M08 | task, queue, finish · Crew | `/api/v1/projects/{projectId}/crew-tasks/{taskId}/progress` | Đích | B3/B5 · khôi phục biên nhận, dòng chờ, vòng sửa và trạng thái khóa. Không nộp trùng. |
| M12 | tracking · Reporter | `/api/v1/reports/{reportId}` | Có | Đã có GET bản thân. Giữ ETag. Mở từ danh sách GET /api/v1/reports sau đăng nhập lại. |
| M13 | tracking · Reporter | `/api/v1/me/reports/{reportId}/progress` | Đích | B4 · tiến độ theo lỗi công khai và yêu cầu bổ sung. repairProgress cũ chưa tương đương. |
| M15 | missions · Operator | `/api/v1/me/drone-missions` | Đích | B6 · me/survey-tasks có sẵn. Bổ sung projectId cho từng chuyến RC4 để mở M16. |
| M16 | mission, leg · Operator | `/api/v1/projects/{projectId}/drone-missions/{missionId}` | Đích | B6 · chung W33. Operator chỉ xem chuyến được giao, tuyến, clip và chặng. |
| M19 | coverage · Operator | `/api/v1/projects/{projectId}/drone-missions/{missionId}/coverage` | Đích | B6 · coverage theo dataset cũ không thay thế tổng hợp chặng và dải thiếu của chuyến. |
| M23 | reportUpload · Reporter | `/api/v1/reporter-evidence/uploads/{uploadId}` | Có | Đã có. Kiểm quyền chủ phiên và trạng thái tải ảnh Reporter. |
| M24 | reportUpload · Reporter | `/api/v1/reporter-evidence/files/{fileId}` | Có | Đã có. Đọc metadata đúng chủ tệp Reporter, kiểm trạng thái xác minh. |
| M28 | media, video · Crew, Operator | `/api/v1/uploads/{uploadId}` | Có | Đã có. Kiểm chủ phiên và mục tiêu tải đúng loại Crew hoặc Drone. |
| M29 | media, video · Crew, Operator | `/api/v1/files/{fileId}` | Có | Đã có. Đối chiếu tệp, checksum và trạng thái trước nộp. |
| M32 | mission · Operator | `/api/v1/projects/{projectId}/drone-missions/{missionId}/eligible-drones` | Đích | B6 · eligible-drones cũ theo surveyTaskId. Phải đối chiếu nhiệm vụ mới và quyền nhận. |

## GET đã có trong mã và còn thiếu trong bản JSON cũ

Bản deploy/fe-handoff/openapi.json trên anh có 151 GET gồm /ready. Dùng REFERENCE để tra cứu các đường dẫn dưới đây. Không tạo thêm API trùng.

- `/api/v1/files/{fileId}/preview`
- `/api/v1/files/{fileId}/preview/content`
- `/api/v1/files/{fileId}/thumbnail/content`
- `/api/v1/projects/{projectId}/ai-jobs/{jobId}/detections`
- `/api/v1/projects/{projectId}/candidate-decisions`
- `/api/v1/projects/{projectId}/defects/{defectId}/sources`
- `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/observation-grants`
- `/api/v1/projects/{projectId}/field-observations`
- `/api/v1/projects/{projectId}/field-observations/{observationId}`
- `/api/v1/projects/{projectId}/reports/{reportId}/possible-matches`

11 GET danh sách G02–G06 đã triển khai. Với dữ liệu sửa chữa cũ, dùng repair-packages/{packageId}/items?mode=FAST_TRACK. Truy vấn này không bao phủ kết quả sửa nhanh RC4 chưa có gói NORMAL. W22 giải quyết nhu cầu đó. Không mở rộng quyền Crew sang toàn dự án.
