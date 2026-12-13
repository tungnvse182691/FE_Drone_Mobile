# 04. Bản đồ màn hình và API

> Cập nhật 14/12/2026. Source FE và từng mốc BE theo [00](00-README.md#1-baseline-và-authority). Bảng ghi wiring/contract, không tự cấp nhãn HTTP hoặc Android PASS.

Các đường dẫn dưới đây tương đối với `/api/v1`. `B` là `Authorization: Bearer`, `K` là `Idempotency-Key`, `V` là `If-Match` mạnh của tài nguyên đang ghi, `—` là không có ba header nghiệp vụ này. Mỗi nhóm ghi vai trò của luồng được mô tả. Backend đánh giá quyền và phạm vi cụ thể của từng request.

ID tra theo [API Catalog canonical](../specs/04_API-Contracts/02_Full-API-Catalog.md). “Delta” đánh dấu endpoint đối chiếu từ source BE sau snapshot catalog. API-237 cho upload cancel là tên dùng trong caller/worklog Operator.

## 0. Inventory đủ 40 màn theo source

Không tính root `app/index.tsx` và các `_layout.tsx`. Route group là một phần đường dẫn điều hướng, không được bỏ để đoán actor. `G` = khách; `R` = Reporter; `C` = Repair Crew; `O` = Drone Operator. Mỗi link trỏ file màn; API chi tiết/method/header nằm trong các nhóm 1–7 bên dưới.

| Route | Source | Actor và precondition | Nhóm API/chức năng |
| --- | --- | --- | --- |
| `/(auth)/index` | [index](../../app/%28auth%29/index.tsx) | G; actor có phiên đi qua guard | Login 002; recovery/reset theo lựa chọn vai trò |
| `/(auth)/register` | [register](../../app/%28auth%29/register.tsx) | G, thông tin đăng ký hợp lệ | 010; không persist password để recovery |
| `/(auth)/otp-verify` | [otp-verify](../../app/%28auth%29/otp-verify.tsx) | Intent/context đăng ký hợp lệ | 011/012; expiry authoritative |
| `/(auth)/force-change-password` | [force-change-password](../../app/%28auth%29/force-change-password.tsx) | Forced context do login cấp | 005; không dùng phiên tự chế |
| `/(reporter)/home` | [home](../../app/%28reporter%29/home.tsx) | G/R, UI theo phiên | Cổng phản ánh/điểm vào 215 |
| `/(reporter)/report` | [report](../../app/%28reporter%29/report.tsx) | G được xem; gửi cần R hợp lệ + ảnh VERIFIED | 211–214/208/216 |
| `/(reporter)/capture` | [capture](../../app/%28reporter%29/capture.tsx) | G/R đúng capture context và camera permission | Camera/GPS/Vault local; không tự nộp |
| `/(reporter)/uploads` | [uploads](../../app/%28reporter%29/uploads.tsx) | R, đúng actor/environment | Hàng đợi private uploads/readback |
| `/(reporter)/track` | [track](../../app/%28reporter%29/track.tsx) | R, chỉ phản ánh của mình | 215 |
| `/(reporter)/report-detail` | [report-detail](../../app/%28reporter%29/report-detail.tsx) | R sở hữu/được nhận publication hợp lệ | 217/218/210 |
| `/(reporter)/report-supplement` | [report-supplement](../../app/%28reporter%29/report-supplement.tsx) | R, reportId/version hiện hành, ảnh VERIFIED | 219 + V/K; 412 tải lại |
| `/(reporter)/feedback` | [feedback](../../app/%28reporter%29/feedback.tsx) | R, context phản hồi sau thao tác | Presentation/kết quả luồng; không gán API mới |
| `/(reporter)/account` | [account](../../app/%28reporter%29/account.tsx) | G/R theo guard | Điểm vào login/profile; không public tracking |
| `/(reporter)/profile` | [profile](../../app/%28reporter%29/profile.tsx) | R có phiên | 047/004/007 |
| `/(crew)/home` | [home](../../app/%28crew%29/home.tsx) | C đúng phiên/phân công | 037/049; tổng quan và local pending |
| `/(crew)/tasks` | [tasks](../../app/%28crew%29/tasks.tsx) | C trong phạm vi hiện hành | 037/078 |
| `/(crew)/receiving` | [receiving](../../app/%28crew%29/receiving.tsx) | C là người nhận, version hiện hành | 135/136/137; không gọi 138 như Supervisor |
| `/(crew)/wo-detail` | [wo-detail](../../app/%28crew%29/wo-detail.tsx) | C, project/task đúng assignment | 080/088/094/096, context sửa thật |
| `/(crew)/navigation` | [navigation](../../app/%28crew%29/navigation.tsx) | C có điểm đích từ task | Geometry/Google Maps đến defect |
| `/(crew)/task-map` | [task-map](../../app/%28crew%29/task-map.tsx) | C, geometry đúng task | 087 |
| `/(crew)/report-defect` | [report-defect](../../app/%28crew%29/report-defect.tsx) | C, field draft/start và task hợp lệ | Nhập số đo/vị trí theo context; 080/146 |
| `/(crew)/viewfinder` | [viewfinder](../../app/%28crew%29/viewfinder.tsx) | C, draft/capture purpose hợp lệ | Camera/GPS/MediaVault; không tự gán VERIFIED |
| `/(crew)/field-review` | [field-review](../../app/%28crew%29/field-review.tsx) | C, start-origin/nháp/phiên và quyền tương ứng | 093/094/095/096/146; offline signed khi đủ gate |
| `/(crew)/progress` | [progress](../../app/%28crew%29/progress.tsx) | C, repair binding/itemVersion/safety | 152–156/161/160; MEASURE_ONLY không sửa |
| `/(crew)/complete` | [complete](../../app/%28crew%29/complete.tsx) | C, finish receipt/AFTER/binding hợp lệ | 157/150 và readback; không tự nghiệm thu |
| `/(crew)/repair-correction` | [repair-correction](../../app/%28crew%29/repair-correction.tsx) | C, current review/intake lineage | 159 + V/K |
| `/(crew)/sync` | [sync](../../app/%28crew%29/sync.tsx) | C, identity + enrollment/snapshot/native gate | 116–118/127/128, Time Anchor/130 |
| `/(crew)/sync-details` | [sync-details](../../app/%28crew%29/sync-details.tsx) | C, journal đúng actor/env/session | 115/123, durable per-item ACK/admission |
| `/(crew)/notifications` | [notifications](../../app/%28crew%29/notifications.tsx) | C, scope thông báo đúng quyền | 039–042, GET scope trước mở nguồn/read |
| `/(crew)/profile` | [profile](../../app/%28crew%29/profile.tsx) | C, phiên/profile hiện hành | 047/004/007, trạng thái thiết bị |
| `/(drone)/home` | [home](../../app/%28drone%29/home.tsx) | O, nhiệm vụ trong scope | 038, local pending |
| `/(drone)/requests` | [requests](../../app/%28drone%29/requests.tsx) | O được giao nhiệm vụ | 038/226 |
| `/(drone)/request-detail` | [request-detail](../../app/%28drone%29/request-detail.tsx) | O, task/version/assignment hiện hành | 226/227, datasets/026/025/028 |
| `/(drone)/request-decline` | [request-decline](../../app/%28drone%29/request-decline.tsx) | O, lý do + V/K + trạng thái cho phép | 230 |
| `/(drone)/work-package` | [work-package](../../app/%28drone%29/work-package.tsx) | O, task package được ghim | 225/104 theo scope |
| `/(drone)/survey-map` | [survey-map](../../app/%28drone%29/survey-map.tsx) | O, package/geometry task | Bản đồ, rendezvous/access point; không sửa geometry |
| `/(drone)/upload` | [upload](../../app/%28drone%29/upload.tsx) | O, current assignment/drone/version, media hợp lệ | Eligible drones, 233–237/029/229 |
| `/(drone)/sync` | [sync](../../app/%28drone%29/sync.tsx) | O, upload/draft cùng identity | Manual resume/cancel/readback; không API-130 |
| `/(drone)/log` | [log](../../app/%28drone%29/log.tsx) | O, journal/dataset được quyền đọc | Dataset/task readback; không fake receipt |
| `/(drone)/profile` | [profile](../../app/%28drone%29/profile.tsx) | O có phiên | 047/004/007 |

Tổng: **Auth 4 + Reporter 10 + Crew 16 + Operator 10 = 40**. Đây là inventory source, không phải 40 màn đều được Android E2E mọi trạng thái. Layout có thể ẩn dock ở camera/map/keyboard theo chủ đích; không thêm route Notifications hoặc quản lý drone cho Operator chỉ để khớp demo.

## 1. Đăng nhập và tài khoản

Màn [(auth)](../../app/%28auth%29/) và hồ sơ ba vai trò Mobile dùng [authApi](../../src/api/authApi.ts), [API client](../../src/api/client.ts) và [khôi phục Reporter](../../src/api/reporterPasswordReset.ts). BE gồm `AuthController`, `ReporterRegistrationsController` và `ReporterPasswordResetController`.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-002 | `POST /auth/android/login` | — | Đăng nhập Android bằng `bareClient`. BE trả phiên và cờ đổi mật khẩu. Mobile chỉ mở route cho Reporter, Operator và Crew. |
| API-003 | `POST /auth/android/refresh` | K tùy chọn | Làm mới phiên Android. FE gửi K; client gom các refresh đồng thời. |
| API-035 | `GET /me` | B | Đọc actor hiện hành sau xác thực. |
| API-047 | `GET /profile` | B | Đọc hồ sơ của chính tài khoản. |
| API-004 | `POST /auth/change-password` | B + K | Đổi mật khẩu khi có phiên. |
| API-005 | `POST /auth/forced-password-change` | — | Đổi mật khẩu bắt buộc bằng ngữ cảnh do bước đăng nhập cấp. |
| API-007 | `POST /auth/logout` | B + K | Đăng xuất. Lệnh đang chờ vẫn được lưu theo phạm vi gốc. |
| API-008 | `POST /auth/password-recovery-requests` | — | Gửi yêu cầu hỗ trợ khôi phục tài khoản nội bộ. |
| API-010 | `POST /auth/reporter-registrations` | K | Tạo yêu cầu đăng ký Reporter. |
| API-011 | `POST /auth/reporter-registrations/resend` | K | Yêu cầu gửi lại OTP. |
| API-012 | `POST /auth/reporter-registrations/verify` | K | Xác thực OTP cho yêu cầu đăng ký. |
| Delta | `POST /auth/reporter/password-reset/request` | — | Yêu cầu OTP đặt lại mật khẩu Reporter. |
| Delta | `POST /auth/reporter/password-reset/confirm` | — | Xác nhận OTP và mật khẩu mới. |

## 2. Reporter và chứng cứ riêng tư

[Form phản ánh](../../app/%28reporter%29/report.tsx), [bổ sung](../../app/%28reporter%29/report-supplement.tsx), [theo dõi](../../app/%28reporter%29/track.tsx), [chi tiết](../../app/%28reporter%29/report-detail.tsx) và [hàng đợi](../../app/%28reporter%29/uploads.tsx) dùng [reporterApi](../../src/api/reporterApi.ts) và [transport upload](../../src/api/uploads.ts). BE gồm `ReportsController` và `ReporterEvidenceController`. Các thao tác bên dưới thuộc Reporter theo phạm vi sở hữu hoặc người nhận bản công bố hợp lệ.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-215 | `GET /reports` | B | Liệt kê phản ánh của tài khoản hiện hành. |
| API-216 | `POST /reports` | B + K | Gửi phản ánh mới với ảnh đã VERIFIED thuộc chủ sở hữu. |
| API-217 | `GET /reports/{reportId}` | B | Đọc phản ánh của mình và phiên bản dùng cho bổ sung. |
| API-218 | `GET /reports/{reportId}/evidence/{evidenceId}/download` | B | Đọc bytes bằng chứng gắn với chính phản ánh qua client xác thực. |
| API-210 | `GET /reporter-evidence/publications/{publicationId}/reports/{reportId}/evidence/{evidenceId}/content` | B | Đọc bytes bằng chứng công bố. Kiểm tra người nhận và bộ publication/report/evidence. FE dùng no-store. |
| API-219 | `POST /reports/{reportId}/supplements` | B + K + V | Nộp bổ sung theo phiên bản của phản ánh. Tải lại chi tiết nếu 412. |
| API-211 | `POST /reporter-evidence/uploads` | B + K | Tạo phiên upload riêng tư của Reporter. |
| API-214 | `POST /reporter-evidence/uploads/{uploadId}/part-urls` | B + K | Xin URL ký trước cho part thuộc phiên. |
| API-213 | `POST /reporter-evidence/uploads/{uploadId}/complete` | B + K + V | Hoàn tất phiên bằng rowversion phiên và ETag từng part. |
| API-212 | `GET /reporter-evidence/uploads/{uploadId}` | B | Đọc trạng thái phiên upload. |
| Delta | `POST /reporter-evidence/uploads/{uploadId}/cancel` | B | Hủy phiên có thể hủy của chính Reporter. |
| API-208 | `GET /reporter-evidence/files/{fileId}` | B | Đọc metadata và kiểm file VERIFIED. |
| API-209 | `GET /reporter-evidence/files/{fileId}/content` | B | Contract đọc bytes theo fileId cho chủ file. Chi tiết phản ánh dùng API-218 và API-210. |

## 3. Operator

[Danh sách khảo sát](../../app/%28drone%29/requests.tsx), [chi tiết](../../app/%28drone%29/request-detail.tsx), [gói công việc](../../app/%28drone%29/work-package.tsx), [upload](../../app/%28drone%29/upload.tsx) và [nhật ký](../../app/%28drone%29/log.tsx) dùng [droneApi](../../src/api/droneApi.ts) và [readback](../../src/api/operatorVideoReadback.ts). BE gồm `SurveyV2Controller` và `SurveyAssessmentsController`. Bảng ghi luồng Operator được phân công.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-038 | `GET /me/survey-tasks` | B | Danh sách nhiệm vụ của Operator hiện tại. |
| API-226 | `GET /survey-tasks/{taskId}` | B | Chi tiết nhiệm vụ và ETag. |
| API-227 | `POST /survey-tasks/{taskId}/accept` | B + K + V | Chấp nhận nhiệm vụ theo phiên bản hiện hành. |
| API-230 | `POST /survey-tasks/{taskId}/decline` | B + K + V | Từ chối nhiệm vụ kèm lý do. |
| API-225 | `GET /survey-tasks/{id}/work-package` | B | Đọc gói công việc và phạm vi khảo sát đã ghim. |
| API-104 | `GET /projects/{projectId}/geometry-package` | B | Contract đọc gói geometry theo thẩm quyền. Gói công việc cung cấp phạm vi của nhiệm vụ; không suy diễn quyền xem toàn tuyến. |
| Delta | `GET /survey-tasks/{taskId}/eligible-drones` | B | Danh sách thiết bị đủ điều kiện theo nhiệm vụ. |
| API-229 | `POST /survey-tasks/{taskId}/datasets` | B + K + V | Nộp dataset mới. `videoFileIds` chứa video mới, `telemetryFileIds = []`, cặp video có `telemetryFileId = null` và `timeOffsetMilliseconds = 0`. |
| Delta | `GET /survey-tasks/{taskId}/datasets` | B | Đọc danh sách dataset theo nhiệm vụ. |
| API-026 | `GET /datasets/{id}` | B | Đọc dataset theo ID. |
| API-025 | `GET /datasets/{datasetId}/coverage` | B | Đọc đánh giá độ phủ nếu có. |
| API-028 | `GET /datasets/{id}/assessments/{assessmentId}` | B | Đọc chi tiết một đánh giá dataset hiện có. |

UI hiện tại chỉ chọn video mới. Contract BE và hồ sơ lịch sử vẫn có thể chứa dữ liệu telemetry/SRT. Xem [worklog video-only](../worklogs/OPERATOR-LOCAL-UI-VIDEO-ONLY-20261130.md).

## 4. Upload theo dự án

Dùng cho Operator (`SURVEY_VIDEO` ở picker hiện tại) và Crew (chứng cứ đúng mục đích, phân công và binding). FE có adapter riêng theo vai trò ở [droneApi](../../src/api/droneApi.ts), [crewApi](../../src/api/crewApi.ts) và [admission ngoại tuyến](../../src/api/crewOfflineAdmission.ts). BE `UploadsController` kiểm quyền theo tài nguyên và mục đích.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-233 | `POST /uploads` | B + K | Tạo phiên upload theo dự án. |
| API-236 | `POST /uploads/{uploadId}/part-urls` | B + K | Xin URL ký trước cho part. |
| API-235 | `POST /uploads/{uploadId}/complete` | B + K + V | Hoàn tất upload bằng phiên bản phiên và ETag từng part. |
| API-234 | `GET /uploads/{uploadId}` | B | Đọc trạng thái upload của phiên. |
| API-029 | `GET /files/{fileId}` | B | Đọc metadata file. Xác minh file VERIFIED trước khi tham chiếu trong lệnh nghiệp vụ. |
| API-237 (Operator) | `POST /uploads/{uploadId}/cancel` | B | Hủy phiên nếu còn đủ điều kiện. Operator có caller và kiểm biên nhận FAILED/upload_cancelled. |
| Delta | `POST /offline/uploads` | B + K | Crew admission cấp phiên upload cho chứng cứ đã gắn với nguồn ký. Đối chiếu origin, hash và file sau xác minh. |

PUT part gửi trực tiếp đến kho file bằng URL ký trước và header do hồ sơ part quy định. Bearer RoadGuard và `Idempotency-Key` thuộc API RoadGuard. API complete và GET readback là các bước riêng.

## 5. Crew FIELD và sửa chữa

[Nhiệm vụ](../../app/%28crew%29/tasks.tsx), [chi tiết](../../app/%28crew%29/wo-detail.tsx), [đo kiểm](../../app/%28crew%29/field-review.tsx), [thi công](../../app/%28crew%29/progress.tsx), [hoàn tất](../../app/%28crew%29/complete.tsx) và [chỉnh sửa](../../app/%28crew%29/repair-correction.tsx) dùng [crewApi](../../src/api/crewApi.ts), [repair workflow](../../src/api/crewRepairWorkflow.ts), [safety workflow](../../src/api/crewSafetyWorkflow.ts) và [review request](../../src/api/crewReviewRequest.ts). BE gồm `FieldInspectionWorkflowController`, `RepairEligibilityController`, `RepairExecutionController`, `RepairSafetyController` và `RepairPackagesController`. Crew cần đúng project, assignment và quyền trên tài nguyên.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-049 | `GET /projects` | B | Dự án trong phạm vi tài khoản. |
| API-037 | `GET /me/inspection-tasks` | B | Hộp việc của Crew hiện tại. |
| API-078 | `GET /projects/{projectId}/field-inspection-tasks` | B | Danh sách nhiệm vụ FIELD trong phạm vi dự án. |
| API-080 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}` | B | Chi tiết nhiệm vụ FIELD và ngữ cảnh sửa chữa nếu có. |
| API-087 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/geometry` | B | Đọc geometry đúng nhiệm vụ. |
| API-088 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/history` | B | Đọc lịch sử của nhiệm vụ FIELD. |
| API-081 | `POST /projects/{projectId}/field-inspection-tasks/{taskId}/accept` | B + K + V | Chấp nhận nhiệm vụ được giao. |
| API-091 | `POST /projects/{projectId}/field-inspection-tasks/{taskId}/reject` | B + K + V | Từ chối nhiệm vụ được giao. |
| API-093 | `POST /projects/{projectId}/field-inspection-tasks/{taskId}/start` | B + K + V | Bắt đầu FIELD và ghi mốc bắt đầu. |
| API-094 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/start-origin` | B | Đọc lại mốc bắt đầu. |
| API-095 | `POST /projects/{projectId}/field-inspection-tasks/{taskId}/submissions` | B + K + V | Nộp hồ sơ FIELD hoặc bổ sung theo hồ sơ cha. |
| API-096 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/submissions/{submissionId}` | B | Đọc lại hồ sơ FIELD. |
| API-085 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/evidence/{fileId}` | B | Đọc metadata chứng cứ theo nhiệm vụ. |
| API-086 | `GET /projects/{projectId}/field-inspection-tasks/{taskId}/evidence/{fileId}/content` | B | Đọc bytes chứng cứ theo nhiệm vụ và file. |
| API-146 | `GET /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/eligibility` | B | Eligibility theo repair package/item. ETag của eligibility khác phiên bản RepairItem dùng để ghi. |
| Delta | `GET /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures` | B | Tìm biện pháp an toàn trong phạm vi Crew được giao. |
| API-152 | `GET /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}` | B | Đọc chi tiết biện pháp an toàn. |
| API-153 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/checks` | B + K + V | Ghi nhận kiểm tra biện pháp. |
| API-154 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/installation` | B + K + V | Ghi nhận lắp đặt biện pháp. |
| API-155 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/warnings/{warningId}/acknowledgement` | B + K + V | Xác nhận đã nhận cảnh báo an toàn. |
| API-156 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/assessment` | B + K + V | Ghi đánh giá trước thi công. |
| API-161 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/execution-start` | B + K + V | Bắt đầu thi công với binding, phiên bản item và điều kiện hợp lệ. |
| API-160 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/execution-finish` | B + K + V | Kết thúc thi công và nhận biên nhận. |
| API-157 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts` | B + K + V | Nộp hồ sơ sau sửa và chứng cứ AFTER đã xác minh. |
| API-159 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts/supplements` | B + K + V | Bổ sung hồ sơ sửa chữa theo quyết định yêu cầu sửa hiện hành. |
| API-150 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/review-requests` | B + K + V | Yêu cầu đánh giá theo workflow repair item. |
| API-092 | `POST /projects/{projectId}/field-inspection-tasks/{taskId}/reviews` | B + K + V | PM trên Web đánh giá hồ sơ FIELD. |
| API-158 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts/reviews` | B + K + V | PM trên Web đánh giá hồ sơ sửa chữa theo nhánh nghiệp vụ. |
| API-147 | `POST /projects/{projectId}/repair-packages/{packageId}/items/{itemId}/final-confirmation` | B + K + V | Supervisor trên Web xác nhận cuối đối với NORMAL. |

## 6. Crew nhận bàn giao và thông báo

[Nhận bàn giao](../../app/%28crew%29/receiving.tsx) dùng [crewReceivingWorkflow](../../src/api/crewReceivingWorkflow.ts). [Thông báo Crew](../../app/%28crew%29/notifications.tsx) dùng [notificationsApi](../../src/api/notificationsApi.ts) và [crewAssignmentNotice](../../src/api/crewAssignmentNotice.ts). BE kiểm phạm vi bằng `BusinessDutyController`, `NotificationsController`, `H6NotificationOperationsController` và repository tương ứng.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-135 | `GET /projects/{projectId}/receiving-requests` | B | Liệt kê yêu cầu nhận bàn giao trong phạm vi. |
| API-136 | `GET /projects/{projectId}/receiving-requests/{requestId}` | B | Đọc yêu cầu và phiên bản trước khi xác nhận. |
| API-137 | `POST /projects/{projectId}/receiving-requests/{requestId}/ack` | B + K + V | Crew là người nhận hiện tại mới được xác nhận. Đọc lại sau gửi. |
| API-138 | `POST /projects/{projectId}/receiving-requests/{requestId}/appointment` | B + K + V | Hẹn lịch là thao tác theo guard của Supervisor. Nhánh PM bổ sung được hướng sang giao lại nhiệm vụ. Crew bị từ chối. |
| API-039 | `GET /notifications` | B | Danh sách thông báo theo quyền người nhận và scope hiện hành. |
| API-040 | `GET /notifications/{notificationId}` | B | Đọc một thông báo và ETag để xác nhận. |
| API-042 | `GET /notifications/{notificationId}/scope` | B | Resolve scope trước khi mở nguồn hoặc xác nhận thông báo kết thúc lượt giao. |
| API-041 | `POST /notifications/{notificationId}/read` | B + K + V | Crew màn này đánh dấu đã đọc cho thông báo kết thúc lượt giao đủ scope. Lưu intent, kiểm lại scope trước POST, dùng GET API-040 kiểm trạng thái đọc sau gửi. |

## 7. Crew đồng bộ ngoại tuyến

[Đồng bộ](../../app/%28crew%29/sync.tsx) và [hàng đợi](../../app/%28crew%29/sync-details.tsx) dùng [device/snapshot](../../src/api/crewOfflineDevice.ts), [workflow ngoại tuyến](../../src/api/crewOfflineWorkflow.ts), [signed sync](../../src/offline/crewSignedSync.ts) và [Time Anchor](../../src/api/crewOfflineTimeAnchor.ts). BE định tuyến qua `OfflineWorkflowController`. Thao tác Crew phụ thuộc actor, project, đăng ký thiết bị và thẩm quyền workflow; bằng chứng production native vẫn chờ nghiệm thu.

| API | Method và path | Header | Thao tác và phạm vi |
| --- | --- | --- | --- |
| API-116 | `POST /projects/{projectId}/offline/devices` | B + K | Đăng ký thiết bị và hai public key phù hợp. |
| API-117 | `GET /projects/{projectId}/offline/devices/{registrationId}` | B | Đọc lại đăng ký và ràng buộc thiết bị. |
| API-118 | `POST /projects/{projectId}/offline/devices/{registrationId}/revoke` | B + K | Thu hồi đăng ký được phép qua lệnh tường minh. |
| API-127 | `POST /projects/{projectId}/offline/snapshots` | B + K | Phát hành snapshot theo nhiệm vụ và thiết bị. |
| API-128 | `GET /projects/{projectId}/offline/snapshots/{snapshotId}` | B | Đọc lại snapshot và xác minh quyền, phiên bản và hash. |
| Delta | `POST /projects/{projectId}/offline/time-anchors` | B + K | Trao đổi mốc đồng hồ cho đăng ký thiết bị đang hợp lệ. |
| API-130 | `POST /projects/{projectId}/offline/sync` | B + K | Gửi batch đã ký. Đọc trạng thái từng origin qua readback. |
| API-115 | `GET /projects/{projectId}/offline/batches/{batchId}` | B | Đọc lại batch và biên nhận theo item. |
| API-123 | `GET /projects/{projectId}/offline/origins/{originId}` | B | Đọc origin để đối soát trạng thái và mapping. |
| API-129 | `POST /projects/{projectId}/offline/starts/reconcile` | B + K | Đối soát mốc bắt đầu theo lineage được cấp. |

Các đường đọc grant/package/artifact 42A thuộc hồ sơ lịch sử có quyền tương ứng. Xem [ma trận Crew](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md) và [luồng ngoại tuyến](05-offline-and-sync.md).

## 8. Contract tích hợp và delta Backend

| Capability | Source và trạng thái FE | Ranh giới cần giữ |
| --- | --- | --- |
| OTP đăng ký `expiresAt`, status/code expiry/recovery | **Đã tích hợp** tại 96bc819/b7a3000; HTTP/Mailpit/Pixel trên Docker local. [DTO BE local](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.DTOs/Authentication/RegistrationIntentResponseDto.cs) | Không đưa expiry trở lại backlog “BE chưa có”. Gmail Ubuntu và contract runtime ở đó chưa xác minh. |
| Reset password Reporter | **Đã tích hợp**, riêng request/confirm; internal employee UI hướng admin | Không dùng opaque 202 làm bằng chứng email tồn tại hoặc mail đã giao. |
| FastTrack đơn vị/ngưỡng gốc API-146 | **Đã tích hợp** ff7458f; Area/DepressionDepth theo PM | Không tự quy đổi nháp cũ hoặc eligibility; giữ bootstrap API-080/itemVersion. |
| Eligible drones, dataset retry/readback, cancel upload | **Đã tích hợp** các caller Operator hiện hành | Không đưa thành missing API do đọc bàn giao BE cũ. Trạng thái sâu Terrain còn thiếu Android evidence, xem 08. |
| Metadata `originalName` tùy chọn | [DTO develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.DTOs/Files/FileMetadataResponseDto.cs) giữ id/status/checksum/mediaType/size/version | Delta additive; chưa ghi nhận FE sử dụng đầy đủ trường mới hoặc nghiệm thu runtime. Không bỏ fallback tên đã có. |
| Crew `visitObservation` | [DTO develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.DTOs/Inspections/FieldInspectionWorkflowDtos.cs): input/view có outcome/occurredAt/detail/inspectedArea | **BE mới, FE chưa tích hợp** trong luồng FIELD hiện hành; cần đánh giá contract/guard và UX theo task được duyệt, không thêm payload giả trong docs task. |
| Drone registry | [Controller develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.API/Controllers/DronesController.cs) và guard service theo Supervisor | `OUT_OF_SCOPE` đối với quyền quản lý của Mobile Operator; eligible drones theo nhiệm vụ là capability khác. |
| Survey preview/review mới | Source remote chủ yếu phục vụ Web/PM | Không tự mở Mobile mutation hoặc tuyên bố đã nghiệm thu video lớn/coverage. |

BE upstream `355e70daf2a347d752fe239c65403ea6c8379d02` là mốc source/contract hiện hành để đối chiếu. Source DTO có `ExpiresAt`, nhưng điều đó không chứng minh runtime Ubuntu đã deploy đúng SHA hoặc HTTP đã chạy ở checkpoint này. Task docs không merge BE, không đổi Docker/endpoint.

Khi bổ sung operation, ghi method/path/actor/status/SHA/delta và preconditions; không tự tạo API ID sau catalog lịch sử. `SOURCE_VERIFIED` về wiring không thay `HTTP_VERIFIED` hoặc `ANDROID_E2E_VERIFIED` tại [08](08-testing-and-acceptance.md).

## Cập nhật mapping 14/12/2026

- **Crew detail:** `app/(crew)/tasks.tsx` gọi `crewInboxOptions()` theo identity/session. Khi đủ task/project ID, detail ưu tiên API-080. API-037 chỉ còn là đường tìm project khi deep link thiếu dữ kiện cần thiết. Safety API-152 được bounded tối đa hai lượt đọc đồng thời. Đây là mapping/source evidence, chưa phải HTTP trace Android.
- **Operator video:** `src/api/droneDatasetWorkflow.ts` giữ URL issuance, byte-range read, PUT signed URL, journal update, ETag, retry/resume, Complete và VERIFIED. `EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS` chỉ điều khiển thử nghiệm trong Dev Client và không thay contract partSizeBytes hoặc headers.
- **Reporter evidence:** `src/api/reporterApi.ts` dùng API-210 và API-218 với `expo/fetch`, binary chunking và private cache. Auth/session/actor guard, MIME/size check, abort và cleanup nằm trên cùng đường request. `app/(reporter)/report-detail.tsx` mở Photo Viewer từ URI đã cache, không tải lại ảnh khi mở rộng.
- **Reporter UI:** camera controls đồng bộ ở `3301467`, Photo Viewer ở `bef6c70`, BottomNav label `Phản ánh` ở `5c8bcbe`. Các thay đổi này không đổi route, API hoặc permission. BottomNav Android regression riêng là `NOT_RUN`.
- **Auth:** API-010/011/012 và password recovery dùng status/code/cooldown theo wrapper auth hiện hành. Không đưa token, cookie hoặc signed URL vào mapping tài liệu.

BE upstream pin để đối chiếu là `355e70daf2a347d752fe239c65403ea6c8379d02`. Mọi HTTP/Android status phải ghi riêng theo evidence thực thi, không suy từ bảng wiring.
