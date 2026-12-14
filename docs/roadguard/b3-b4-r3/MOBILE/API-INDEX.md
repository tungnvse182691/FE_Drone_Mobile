# MOBILE · Bảng tra API theo chức năng

Dự thảo B3/B4 · Không xác nhận endpoint đã triển khai. Tra request, response và mã lỗi đầy đủ tại openapi.yaml. Quy tắc ưu tiên ở MOBILE.md. Mỗi mã là operationId trong ui-flow.yaml. Dấu gạch ngang nghĩa là không có tham số khai báo riêng.

## Nhận việc và tải gói

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M01 · Crew | tasks | Hộp việc của tôi | `GET /api/v1/me/crew-tasks` | cursor, limit | 200 |
| M02 · Crew | task | Chi tiết và quyền thao tác | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}` | — | 200 |
| M03 · Crew | task | Nhận online toàn nhiệm vụ | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/accept` | Idempotency-Key, If-Match | 200 |
| M04 · Crew | task | Từ chối lần giao đầu | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/decline` | Idempotency-Key, If-Match | 200 |
| M05 · Crew | bundle | Tải gói hiện trường đúng bản | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle` | assignmentId | 200 |
| M06 · Crew | bundle | Tải ảnh đối chiếu của việc | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}` | — | 200 |

## Kết quả và đồng bộ

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M07 · Crew | queue | Đồng bộ kết quả theo dòng | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/result-batches` | Idempotency-Key | 200 |
| M08 · Crew | task, queue, finish | Khôi phục biên nhận và tiến độ | `GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/progress` | assignmentId, round, batchId | 200 |
| M09 · Crew | finish | Kết thúc khảo sát, đo hoặc xác minh | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/complete` | Idempotency-Key, If-Match | 200 |
| M10 · Crew | finish | Nộp toàn gói NORMAL | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/submit-normal` | Idempotency-Key, If-Match | 200 |

## Phản ánh Reporter

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M11 · Reporter | reportForm | Tạo phản ánh | `POST /api/v1/reports` | Idempotency-Key | 201 |
| M12 · Reporter | tracking | Đọc phản ánh của tôi | `GET /api/v1/reports/{reportId}` | — | 200 |
| M13 · Reporter | tracking | Lý do bổ sung và tiến độ đã công bố | `GET /api/v1/me/reports/{reportId}/progress` | — | 200 |
| M14 · Reporter | reportForm | Bổ sung vào cùng báo cáo | `POST /api/v1/reports/{reportId}/supplements` | Idempotency-Key, If-Match | 200 |

## Chuyến bay và độ phủ

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M15 · Operator | missions | Danh sách nhiệm vụ Drone | `GET /api/v1/me/drone-missions` | cursor, limit | 200 |
| M16 · Operator | mission, leg | Xem tuyến và từng chặng | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}` | — | 200 |
| M17 · Operator | mission | Nhận hoặc từ chối chuyến bay | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/response` | Idempotency-Key, If-Match | 200 |
| M18 · Operator | leg | Nộp một phiên bản clip cho chặng | `POST /api/v1/projects/{projectId}/drone-missions/{missionId}/legs/{legId}/clips` | Idempotency-Key, If-Match | 202 |
| M19 · Operator | coverage | Xem kết quả kiểm tra và nộp bù | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/coverage` | — | 200 |
| M32 · Operator | mission | Danh sách Drone hợp lệ | `GET /api/v1/projects/{projectId}/drone-missions/{missionId}/eligible-drones` | cursor, limit | 200 |

## Tệp Reporter

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M20 · Reporter | reportUpload | Tạo phiên tải tệp | `POST /api/v1/reporter-evidence/uploads` | Idempotency-Key | 201 |
| M21 · Reporter | reportUpload | Lấy URL tải từng phần | `POST /api/v1/reporter-evidence/uploads/{uploadId}/part-urls` | Idempotency-Key | 200 |
| M22 · Reporter | reportUpload | Kết thúc multipart | `POST /api/v1/reporter-evidence/uploads/{uploadId}/complete` | Idempotency-Key, If-Match | 202 |
| M23 · Reporter | reportUpload | Theo dõi phiên | `GET /api/v1/reporter-evidence/uploads/{uploadId}` | — | 200 |
| M24 · Reporter | reportUpload | Đối chiếu tệp đã xác minh | `GET /api/v1/reporter-evidence/files/{fileId}` | — | 200 |

## Tệp hiện trường và Drone

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M25 · Crew · Operator | video | Tạo phiên tải tệp | `POST /api/v1/uploads` | Idempotency-Key | 201 |
| M26 · Crew · Operator | media, video | Lấy URL tải từng phần | `POST /api/v1/uploads/{uploadId}/part-urls` | Idempotency-Key | 200 |
| M27 · Crew · Operator | media, video | Kết thúc multipart | `POST /api/v1/uploads/{uploadId}/complete` | Idempotency-Key, If-Match | 202 |
| M28 · Crew · Operator | media, video | Theo dõi phiên | `GET /api/v1/uploads/{uploadId}` | — | 200 |
| M29 · Crew · Operator | media, video | Đối chiếu tệp đã xác minh | `GET /api/v1/files/{fileId}` | — | 200 |

## Nguồn ảnh Crew

| Mã · quyền | Màn hình | Khi dùng | HTTP | Tham số ngoài path | Thành công |
|---|---|---|---|---|---|
| M30 · Crew | media | Tải bằng chứng theo nguồn offline đã cấp | `POST /api/v1/offline/uploads` | Idempotency-Key | 201 |
| M31 · Crew | queue | Đối chiếu quyền tải ảnh đã khai báo offline | `POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions` | Idempotency-Key | 201 |
| be_post_projects_projectId_offline_sync · Crew | queue | Gửi nhật ký đã ký qua client hiện hữu | `POST /api/v1/projects/{projectId}/offline/sync` | Idempotency-Key, If-Match | 200 |


## Reporter capture contract · B4

The first photo in each Report must carry live GPS metadata. Subsequent photos are supplementary evidence for the same Report. To report another physical defect, create another Report with the **Add another report** action. The client must never split or merge defects from photo count or GPS proximity.
