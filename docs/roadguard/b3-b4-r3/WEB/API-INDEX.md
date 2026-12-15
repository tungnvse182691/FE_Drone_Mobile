# WEB · Bảng tra API theo chức năng

Dự thảo B3/B4 · Không xác nhận endpoint đã triển khai. Tra request, response và mã lỗi đầy đủ tại openapi.yaml. Quy tắc ưu tiên ở WEB.md. Mỗi mã là operationId trong ui-flow.yaml. Dấu gạch ngang nghĩa là không có tham số khai báo riêng.

## Chính sách Fast Track

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W01 · PM · Supervisor | policy | Tra cứu sáu nhãn | `GET /api/v1/catalog/defect-types` | — | 200 |
| W02 · PM | policy, dispatch, planDetail | Kiểm điều kiện tạo và giao | `GET /api/v1/projects/{projectId}/fast-track-policies/current` | — | 200 |
| W03 · PM | policy | Lưu nháp chính sách | `POST /api/v1/projects/{projectId}/fast-track-policies/drafts` | Idempotency-Key | 201 |
| W04 · PM | policy | Đọc nháp để sửa hoặc duyệt | `GET /api/v1/projects/{projectId}/fast-track-policies/drafts/{draftId}` | — | 200 |
| W05 · PM | policy | Duyệt và phát hành cả bản | `POST /api/v1/projects/{projectId}/fast-track-policies/drafts/{draftId}/publish` | Idempotency-Key, If-Match | 201 |
| W06 · PM · Supervisor | policy, review | Đọc bản chính sách lịch sử | `GET /api/v1/projects/{projectId}/fast-track-policies/revisions/{revisionId}` | — | 200 |

## Điều phối Reporter

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W07 · Supervisor | routing | Xem hồ sơ và các tuyến có thể điều phối | `GET /api/v1/cases/{caseId}/routing` | reportId | 200 |
| W08 · Supervisor | routing | Điều phối về dự án | `POST /api/v1/cases/{caseId}/route` | Idempotency-Key, If-Match | 200 |
| W09 · Supervisor | routing | Yêu cầu Reporter chụp bổ sung | `POST /api/v1/cases/{caseId}/supplement-requests` | Idempotency-Key, If-Match | 201 |
| W36 · Supervisor | routing | Danh sách báo cáo cần điều phối | `GET /api/v1/routing-inbox` | cursor, limit | 200 |
| W41 · Supervisor | routing | Xem ảnh trước khi điều phối | `GET /api/v1/cases/{caseId}/reports/{reportId}/files/{fileId}` | — | 200 |

## Xác minh phản ánh

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W10 · PM | verify | Đọc kết quả xác minh đúng Case | `GET /api/v1/cases/{caseId}/verification` | — | 200 |
| W11 · PM | verify | Kết luận xác minh | `POST /api/v1/cases/{caseId}/conclusions` | Idempotency-Key, If-Match | 200 |
| W37 · PM | verify | Hàng chờ kết luận của dự án | `GET /api/v1/projects/{projectId}/verification-inbox` | cursor, limit | 200 |

## Kiểm tra AI

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W12 · PM | inboxAI | Mở khung AI chờ kiểm | `GET /api/v1/projects/{projectId}/ai-candidates` | missionId, cursor, limit | 200 |
| W13 · PM | inboxAI | Kết luận khung AI | `POST /api/v1/projects/{projectId}/ai-candidates/{candidateId}/decision` | Idempotency-Key, If-Match | 200 |

## Kho lỗi và bản đồ

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W14 · PM · Supervisor | map, verify | Kho theo tuyến và nguồn | `GET /api/v1/projects/{projectId}/defects/worklist` | routeId, cursor, limit | 200 |
| W15 · PM | map, verify | Gắn nguồn, tạo lỗi tại điểm hoặc tách nguồn có bằng chứng | `POST /api/v1/projects/{projectId}/routes/{routeId}/source-decisions` | Idempotency-Key, If-Match | 200 |
| W16 · PM · Supervisor | map | Bản đồ mật độ | `GET /api/v1/projects/{projectId}/routes/{routeId}/density` | from, to | 200 |
| W35 · PM · Supervisor | inboxAI, map, review, planDetail, acceptance, verify | Xem bằng chứng theo ngữ cảnh | `GET /api/v1/projects/{projectId}/evidence/{fileId}` | sourceId | 200 |
| W39 · PM · Supervisor | map, dispatch, flights | Phạm vi tuyến dùng cho bản đồ | `GET /api/v1/projects/{projectId}/routes/{routeId}` | — | 200 |

## Phân công Crew

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W17 · PM · Supervisor | dispatch, jobs, planDetail | Danh sách việc và khóa tuyến | `GET /api/v1/projects/{projectId}/crew-tasks` | routeId, cursor, limit | 200 |
| W19 · PM | dispatch | Tạo việc chưa giao | `POST /api/v1/projects/{projectId}/crew-tasks` | Idempotency-Key | 201 |
| W18 · PM · Supervisor | dispatch, jobs | Chi tiết giao Crew | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}` | — | 200 |
| W20 · PM | dispatch | Giao đầu và cố định chính sách | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/assign` | Idempotency-Key, If-Match | 200 |
| W21 · PM | jobs | Đổi người duy nhất một lần | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/reassign` | Idempotency-Key, If-Match | 200 |
| W40 · PM | dispatch, jobs, planDetail, flights | Lấy người đủ điều kiện | `GET /api/v1/projects/{projectId}/assignees` | routeId, role, cursor, limit | 200 |
| W42 · PM | jobs | Điều chỉnh hạn nhiệm vụ | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/deadline` | Idempotency-Key, If-Match | 200 |

## Hậu kiểm hiện trường

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W22 · PM · Supervisor | review | Hậu kiểm PM và kết quả Fast Track chỉ đọc của Supervisor | `GET /api/v1/projects/{projectId}/results` | taskId, cursor, limit | 200 |
| W23 · PM | review | Hậu kiểm khảo sát hoặc Fast Track | `POST /api/v1/projects/{projectId}/results/{resultId}/review` | Idempotency-Key, If-Match | 200 |

## Phương án NORMAL

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W24 · PM · Supervisor | plans | Danh sách kế hoạch | `GET /api/v1/projects/{projectId}/repair-packages/submissions` | cursor, limit | 200 |
| W25 · PM | plans | Trình toàn kế hoạch NORMAL | `POST /api/v1/projects/{projectId}/repair-packages/submissions` | Idempotency-Key | 201 |
| W26 · PM · Supervisor | planDetail | Đọc bản đề nghị, bản đồ và bằng chứng | `GET /api/v1/projects/{projectId}/repair-packages/{packageId}` | — | 200 |
| W27 · Supervisor | planDetail | Chốt nguyên phiên bản | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/decision` | Idempotency-Key, If-Match | 200 |
| W28 · PM | planDetail | Giao NORMAL trọn gói | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/dispatch` | Idempotency-Key, If-Match | 201 |

## Nghiệm thu NORMAL

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W29 · PM · Supervisor | acceptance | Theo dõi thi công và duyệt gói | `GET /api/v1/projects/{projectId}/repair-packages/{packageId}/execution` | — | 200 |
| W30 · PM | acceptance | Duyệt từng lỗi sau khi nộp đủ | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/attempts/{attemptId}/review` | Idempotency-Key, If-Match | 200 |
| W31 · Supervisor | acceptance | Xác nhận hoàn tất và nhả tuyến | `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/final-confirmation` | Idempotency-Key, If-Match | 200 |

## Điều hành Drone

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| W32 · PM | flights | Giao hành trình Drone | `POST /api/v1/projects/{projectId}/drone-missions` | Idempotency-Key | 201 |
| W38 · PM | flights | Tìm nhiệm vụ Drone trong dự án | `GET /api/v1/projects/{projectId}/drone-missions` | cursor, limit | 200 |
| W33 · PM | coverage | Theo dõi chặng và độ phủ | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}` | — | 200 |
| W34 · PM | coverage | Yêu cầu bổ sung đúng chặng | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/supplements` | Idempotency-Key, If-Match | 200 |
