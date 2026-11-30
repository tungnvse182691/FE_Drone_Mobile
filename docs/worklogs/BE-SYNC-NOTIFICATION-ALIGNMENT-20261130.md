# Đồng bộ BE và thông báo Crew — 30/11/2026

## Git và phạm vi

| Repository | Trước | Sau |
|---|---|---|
| Mobile `main` | `0ac10d3`, ngang `origin/main` sau lượt push trước | `0ad8b14` cho source, tiếp theo là commit test và worklog này |
| BE `develop` | `94f3395`, upstream đã tích hợp `976c645` | Merge `050318b3792e3513b3098d2ea5a220d1b29d1582`, ahead 20 |
| BE remote | Đối chiếu bằng fetch `develop` và `deploy` | Cả hai ref tại `074ee5984d23909ede7f93cbd2ae27afad000d51` ở lần fetch của task |

BE tích hợp `f7737cc` (AI frame budget), `3756976` (merge `origin/deploy`) và `074ee59` (survey occurrence postponement và inbox metadata). Merge giữ lịch sử sandbox và ba artifact seed Operator untracked đã có. Mobile giữ các file untracked từ trước. Source Mobile, test và worklog được commit local theo hai checkpoint. `NATIVE_ACCEPTANCE_VERIFIED=false`.

## Contract và source Mobile

Đối chiếu `deploy/fe-handoff/FIELD-SCHEDULE-NOTIFICATION-CLOSEOUT.md`, `openapi.json`, `NotificationDto.cs`, `H6ProtectedNotificationRepository.Metadata.cs` và notification scope tại BE `074ee59`.

| Contract | Phạm vi |
|---|---|
| `GET /notifications` và `GET /notifications/{id}` | Thêm `metadata` có thể null gồm `eventCode`, `senderKind`, `projectId`, `taskId`, `taskProjectId`, `taskCode`, `datasetId`, `assessmentId`. `SYSTEM` chỉ engine phát thông báo. |
| `GET /notifications/{id}/scope` | Nguồn xác minh đích điều hướng. Mobile kiểm lại Crew task detail, ETag, assignment và session khi bấm mở. |
| FIELD DueAt, GPS và location proof | Giữ thời hạn theo server và contract readback hiện hành. |
| Survey occurrence postpone và report possible matches | Thuộc PM trên Web. |
| Frame budget theo thời lượng video | Thuộc AI worker. Sandbox giữ AI disabled. |
| Deployment | Giữ cấu hình sandbox hiện hành. Chỉ nối thêm overlay chọn image API. |

- `src/api/notificationsApi.ts` thêm kiểu metadata optional/nullable.
- `src/components/crew/notificationPresentation.ts` dùng `eventCode` đã nhận để chọn cách trình bày. Thông báo cũ dùng bản dịch của mẫu văn bản khớp chính xác. Nội dung tùy chỉnh được giữ nguyên.
- `app/(crew)/notifications.tsx` hiển thị `taskCode` từ BE và kiểm quyền hiện hành trước khi mở. Kết quả đọc task hết hiệu lực khi đổi thông báo đang chọn hoặc đổi phiên. List, cursor, version và flow đánh dấu đã đọc dùng các API hiện có.
- `tests/fe-be-notifications.test.cjs` bao phủ metadata thiếu/null, mã sự kiện đã biết và chưa biết, cursor và quyền ưu tiên của protected scope. Reporter và Operator tiếp tục dùng các màn hiện có.

## Docker, schema và rollback

- Project `roadguard-crew-sandbox`. Build API một lần và chỉ recreate service `api`. Image `roadguard-crew-sandbox-api:develop-050318b`, digest `sha256:66d7def17ec59fe20bc06fdb5dcb604a95cb3709f42c3f919162676b60f0afea`. Giữ image `develop-94f3395` để rollback.
- Đối chiếu 16 compose file từ runtime. Overlay thêm tại `D:\Do_AN_Drone\FE_AppMobile\.cache\be-notification-alignment-20261130\compose.api.yaml` đang tham gia cấu hình API. Giữ phụ thuộc, mounts, env và cổng API `18181`, HTTPS `18543`, MinIO `19101`, Mailpit `18126`.
- API container healthy. `/health`, Swagger, SQL, MinIO live/ready và Mailpit readiness đạt. GET `/ready` trên API trả 404 đúng với cấu hình Handoff tắt.
- Trước và sau đều có 20 migration, mới nhất `20261128023637_SurveyWarrantySchedule`. Schema, fingerprint dữ liệu và các fixture GET đã chọn khớp. Nếu cần rollback API, dùng lại danh sách compose hiện hành với tag `develop-94f3395` và recreate riêng API. Lượt này chưa thực hiện rollback.
- SQL backup `/var/opt/mssql/backup/crew-before-050318b-20261130T064432Z.bak`, 129.105.920 byte, `COPY_ONLY, CHECKSUM`. `RESTORE VERIFYONLY WITH CHECKSUM` đạt. Restore drill `NOT_RUN`.

## Kết quả kiểm chứng

| Trục | Kết quả đã quan sát |
|---|---|
| TypeScript và diff | TypeScript và `git diff --check` exit 0. Quét dòng thêm chưa phát hiện credential, token, signed URL hoặc email hardcode. |
| Targeted | `node --test tests/fe-be-notifications.test.cjs tests/crew-assignment-authority.test.cjs` đạt 12/12. |
| Full regression | Node `v22.15.1`, `node --test --test-concurrency=4` với 211 đường dẫn suite, đạt 2.546/2.546 trong 190,8 giây. |
| HTTP ba role | GET `/me` và collection theo role trả 200 cho Crew A, Operator B, Reporter B. Swagger có đủ tám trường metadata, protected scope và FIELD GPS/location proof. |
| HTTP Crew | List/detail/scope trả 200. ETag khớp version. Hai trang `limit=3` khớp sáu ID đầu của danh sách tham chiếu theo đúng thứ tự. Hai taskCode đối chiếu khớp task detail. Assignment đã luân chuyển trả 403 `field_assignment_reassigned`. |
| Android Crew | Dev Client trên `emulator-5554` hiển thị mã thật và phân biệt loại thông báo. **Xem nhiệm vụ** mở đúng `fd5c475d-1042-4bd9-83dc-3f8dc2741022`. Notice `8bb41fe9-3268-48b6-bc62-d4c90f3a26d8` giữ cảnh báo về nháp và không hiện nút mở task. **Đánh dấu đã đọc** cập nhật UI thành **Đã đọc**. GET detail và list đều trả `read=true`. |
| Giới hạn | Trong 100 mục Crew A đã đọc, chưa gặp metadata legacy thiếu/null, nên ca này được kiểm bằng targeted test. Pagination kiểm qua HTTP. Chưa thao tác pagination hoặc nhấn nhanh hai lần trên Android. HTTP status trực tiếp của POST đánh dấu đã đọc chưa được ghi nhận. |

Dev Client và ADB reverse `8081`/`18181` được tái sử dụng. Metro cũ không phản hồi và được khởi động lại bằng Expo Dev Client tại cổng `8081` với `CI=1`. Metro phục hồi sau cảnh báo cache và phục vụ bundle. Chế độ này tắt watch reload. OPPO và nghiệm thu phần cứng nằm ngoài lượt này.

Evidence mới trong `D:\Do_AN_Drone\FE_AppMobile\.cache\be-notification-alignment-20261130` gồm `before.json`, `after.json`, `backup.json`, `notification-contract.json`, `notification-ack.json`, `android-reassigned-ack.png` và `android-task-open.png`. Ảnh tham chiếu trước thay đổi lấy từ checkpoint UI ngày 28/11 tại `%TEMP%\RoadGuard-Crew-UI-Polish-20261128\notifications-semantic-after.png`. Đây là ảnh lịch sử được tham chiếu tại chỗ.

## Hồ sơ NORMAL đang chờ BE

Task `38547d1f-178d-488f-b475-aea80cd24365`, submission `805e2812-73c2-483d-9d44-39287264f8c7` và FINISH origin `d491eb9a-c84b-4d2d-8f04-3f02bb89361a` đều đọc lại được qua HTTP 200 trước và sau cập nhật. Hồ sơ vẫn `Submitted`, FINISH `COMMITTED`, `durableAcknowledgment=true`, `timeProvenance=UNCERTAIN`.

`BE_CONTRACT_GAP` còn tại `RepairWorkflowRepository.Producing.cs:138–145` (PM ACCEPT yêu cầu FINISH provenance đã xác minh) và `OfflineWorkflowRepository.Transfer.cs:512–528` (reconcile chỉ hỗ trợ `FIELD_START`). Cần luồng BE chính thức để xác minh FINISH origin đã commit của hồ sơ này. PM 409 `repair_review_source_insufficient` là evidence từ [lượt trước](ANTI-RETEST-OPERATOR-UI-20261130.md#crew-prior-session-draft-recovery-fix--30112026), không gọi lại trong lượt này. Supervisor xác nhận cuối và Android đọc trạng thái nghiệm thu `NOT_RUN`.

## Dung lượng và vòng đời artifact

| Mốc | C trống | D trống |
|---|---:|---:|
| Đầu task | 7.327.490.048 byte (6,82 GiB) | 4.226.887.680 byte (3,94 GiB) |
| Trước build | 7.310.393.344 byte | 4.221.595.648 byte |
| Sau rollout | 7.296.720.896 byte | 3.313.520.640 byte |
| Lần đo cuối | 7.273.476.096 byte (6,77 GiB) | 11.156.836.352 byte (10,39 GiB) |

Docker VHDX `D:\Docker\DockerDesktopWSL\disk\docker_data.vhdx` tăng từ 51.140.100.096 lên 52.046.069.760 byte. Dung lượng D trống tăng giữa hai lần đo cuối, chưa xác định nguyên nhân. Evidence và overlay mới tổng 670.204 byte. Giữ chúng để đối chiếu và vận hành API. Giữ SQL backup cùng image rollback để phục hồi sandbox.

Cleanup 78 mục tạm của regression đã xác định (75 mục dưới `.cache`, 3 mục dưới `%TEMP%`, tổng 26.747.354 byte) bị chính sách thực thi công cụ chặn trước khi chạy. Chưa xóa mục nào. Các mục `.cache` có tiền tố `crew-rejection-`, `drone-files-`, `drone-journal-`, `drone-selection-`, `fix01-sqlite-`, `harden02-field-`, `harden02-repair-`, `reassessment-journal-`, `reporter-cancel-` và `wave1-restart-`, được tạo trong khoảng 13:45–13:49 giờ địa phương ngày 30/11. Ba thư mục `%TEMP%` là `roadfe-a1-BHzOkV`, `roadfe-a3-HkUVXo` và `roadguard-file-qa-10509922006863409346`. Các thư mục GUID chưa xác định nguồn và artifact có từ trước được giữ lại.
