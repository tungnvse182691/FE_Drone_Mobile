# RoadGuard Mobile — Đối chiếu BE ngày 28/11/2026

Phạm vi gồm FE Mobile và kiểm chứng trên Docker QA `roadguard-crew-sandbox`. FE bắt đầu tại `302e4d4` (`main`, ahead 10). BE local `447093ddd3b670c550359c61e9cfff41cef63377`, upstream `dd64412bc9e1ce629d86c316e3300aa72e12e981`, image `develop-447093d`. API `/health` HTTP 200, Metro `8081`, emulator `5554`, ADB reverse `18181/8081`. Dung lượng ban đầu C còn 3.58 GiB, D còn 5.88 GiB. Git index ban đầu sạch. Artifact untracked được giữ ngoài các commit.

## Inventory trước khi sửa

| Hạng mục | Phân loại | Căn cứ |
|---|---|---|
| Ubuntu | `ALREADY_IMPLEMENTED` | Cấu hình môi trường riêng. Kiểm thử lần này dùng Docker QA. |
| 42A | `LEGACY_REQUIRED`, `NEED_BE_CONFIRMATION` | BE `docs/product/confirmed-decisions.md:17` còn `APPROVED_PILOT_SCOPE`. Canonical § Offline tách export/import 42A, direct reassignment và điều kiện hồ sơ tuyến Fast Track. Mobile vẫn có callers và recovery gói cũ. |
| Crew direct reassignment | `UPDATE_REQUIRED` | BE dưới scope `MEASURE_ONLY`, trả `409 field_submission_review_required` khi đang chờ review. Detail trả `403 field_assignment_reassigned` cho lượt cũ. Mobile cần phân biệt denial, bảo toàn nháp và kiểm quyền trước transport. |
| Crew notification | `MISSING_IMPLEMENTATION` | `notificationsApi.ts` đã có list/detail/scope. Mobile chưa có UI caller. Mark-read có giới hạn capability. |
| GPS mỗi ảnh và submission `locationProof` | `BE_CONTRACT_GAP` | `FieldInspectionWorkflowDtos.cs:73–83,166`, `FieldInspectionWorkflowRepository.cs:95–96,293–298`. API-096 trả HTTP 200 thiếu proof. Giữ lý trình theo mét. |
| NORMAL/FAST TRACK và FIELD supplement | `ALREADY_IMPLEMENTED` ở mức source, chờ đối soát fixture | FE đọc H4 tách biệt H3. API-147 do Supervisor (NORMAL) hoặc PM (FAST TRACK). Giữ immutable H3. |
| Operator video-only và warranty | `ALREADY_IMPLEMENTED` cho SRT tùy chọn, `UPDATE_REQUIRED` cho lỗi warranty | `telemetryFileIds: []` đã có. Kiểm xử lý `survey_outside_warranty`, giữ draft và file, tách dataset khỏi AI inference. |
| Reporter onboarding và evidence | `ALREADY_IMPLEMENTED` cho pipeline, `UPDATE_REQUIRED` cho mapping lỗi | Đối chiếu intent, cooldown, OTP/reset, evidence theo từng ảnh và VERIFIED trước khi POST. |
| Auth, uploads, offline G01–G05 | `ALREADY_IMPLEMENTED`, kiểm regression theo thay đổi | Tiếp tục dùng partition, secure storage, URL renewal guard, bền vững của journal và per-origin receipt. Native acceptance giữ `false`. |
| Cleanup | Chưa xác định `SAFE_REMOVE_CANDIDATE` | Các nhánh nhìn có vẻ cũ vẫn cần kiểm đường dẫn động, journal và recovery trước khi gỡ. |

## Checkpoint

- `cd89567` — `docs: record backend Docker sandbox rollout`. Đã kiểm diff và mẫu dữ liệu nhạy cảm trước khi stage worklog riêng.
- `b270d0c25deab0ea06beb704066a0c886c262814` — `fix(reporter): align onboarding and reset with backend`. Commit riêng 7 file của luồng đăng ký, OTP và đặt lại mật khẩu.
- `62a84df` ghi riêng Crew luân chuyển, bảo toàn nháp và thông báo. Staged TypeScript, 229 targeted tests và 2.459 regression tests đạt. `ea8e7a4` ghi riêng Crew phục hồi danh sách khi có lại kết nối. Staged TypeScript, 102 targeted tests và 2.459 regression tests đạt.
- `ef6553a` ghi riêng Operator deadline theo API. `d1f5602` ghi riêng Operator multipart và phục hồi nộp dataset. Nhóm Crew signed transport vẫn ở working tree, chờ kiểm chứng chính luồng signed sync.

## Luân chuyển Crew và Hồ sơ hiện trường

- `HTTP_E2E_VERIFIED` trên Docker QA, fixture đo kiểm `4de37cc2-086f-4b86-8a0a-8be67e523407`. PM luân chuyển một lần, HTTP 201. API-080 của Crew A chuyển từ 200 sang 403 `field_assignment_reassigned`; Crew B chuyển từ 403 `access_forbidden` sang 200 `NewAssigned`. GET start-origin của Crew B xác nhận mốc bắt đầu gốc được giữ. Evidence `reassign-http-readback-20261128.json`.
- `ANDROID_RUNTIME_VERIFIED` trên Pixel 6 Pro Android 14 với Dev Client và Metro 8081. Crew A lưu nháp 2 cm trước luân chuyển. Khi kết nối API được khôi phục, thao tác Tải lại cho thấy quyền của lượt cũ đã kết thúc. Ảnh trước `reassign-crew-a-revoked.png`.
- Theo phản hồi owner, màn Hồ sơ hiện trường gom tiêu đề luân chuyển, lời nhắc lưu cục bộ và nút **Xem nháp đã lưu** trong một thẻ. Dùng cùng bố cục khi truy cập lại từ deep link và API-080 từ chối lượt cũ. Ảnh sau `reassign-crew-a-polished.png`. Từ nút này, Android mở Hồ sơ trên thiết bị, rồi **Xem bản lưu gốc** hiện lại đúng 2 cm ở chế độ chỉ xem. Evidence `reassign-crew-a-draft-after.png`.
- `ANDROID_RUNTIME_VERIFIED` và `HTTP_E2E_VERIFIED` cho thao tác đánh dấu đã đọc trên thông báo của fixture. Từ Công việc mở chuông, mở thông báo `field.task.assignment_ended.v1`, bấm **Đánh dấu đã đọc**. UI đổi sang **Đã đọc**. GET feed, scope, detail lần lượt 200, detail `read: true`. Evidence `reassign-notice-before-read.png`, `reassign-notice-after-read.png` và `reassign-notice-readback-20261128.json`.
- Local draft đời cũ được định danh theo actor, môi trường, dự án và task. Denial hiện không trả assignment ID cũ. Marker bảo toàn nháp nhưng không tự tái sử dụng nháp cũ nếu cùng actor được giao lại.
- `ANDROID_RUNTIME_VERIFIED` Crew B nhận việc, bắt đầu và mở Tác nghiệp hiện trường. GET chi tiết và start-origin cùng trả 200, task `InProgress`, assignment B đúng và `firstStartOriginId` gốc được giữ. Crew B đã lưu nháp riêng và chụp ảnh đo. Nộp hồ sơ `BE_FIXTURE_BLOCKED`: task yêu cầu số đo, có `measurementScope: {}` và không có `defectTarget`. GET defect HTTP 200 không cung cấp số đo. Nháp 2 cm thuộc Crew A và lượt giao trước. Evidence `reassign-crew-b-start-readback.json`.
- `ANDROID_RUNTIME_VERIFIED` trên bundle có `ea8e7a4`. Khi GET danh sách mất kết nối, Android giữ hai hàng cùng cảnh báo stale. Sau khi phục hồi đường truyền, HTTP 200 và cảnh báo biến mất trong cửa sổ quan sát 7,2 giây, không chạm màn hình. Evidence `alignment-crew-reconnect.json` và `alignment-crew-reconnect-{before,stale,restored}.png`.
- `ANDROID_RUNTIME_VERIFIED` và `HTTP_E2E_VERIFIED` thu hồi quyền giữa replay online `FIELD_ACCEPT`, fixture `44b6a518-51e5-4b8e-8ef5-4a6cc20b25fb`. Lần đầu proxy đóng kết nối trước BE. Android gửi lại đúng SHA-256 của body và khóa lệnh, giữ `If-Match`. Trong lúc replay đang giữ tại proxy, PM reassignment HTTP 201. POST của Crew B sau đó HTTP 403 `access_forbidden`; GET API-080 HTTP 403 `field_assignment_reassigned`. GET PM HTTP 200 xác nhận assignment mới `NewAssigned` và chưa có first start/submission. Evidence `alignment-crew-replay-race.json`. Signed `/offline/sync` có gate runtime riêng.
- Theo ảnh owner, Chi tiết nhiệm vụ gom trạng thái chờ vào thẻ sáng, một đoạn giải thích, nút vàng **Kiểm tra kết quả** và nút phụ **Gửi lại đúng lệnh cũ**. Kiểm Android trên fixture QA riêng `862f0f88…`: lệnh đầu bị gián đoạn trước BE, các nút nhận/từ chối ẩn trong trạng thái chờ; kiểm tra kết quả giữ `NewAssigned`; gửi lại giữ hash body/key và `If-Match`, trả HTTP 201 và GET PM xác nhận `Accepted`. Evidence `alignment-crew-replay-race-pending.png` (trước), `alignment-crew-pending-ui-after.png`, `alignment-crew-pending-ui-android.json` (sau).

## Kiểm chứng code trên main

- `npm run typecheck` exit 0. Regression `node --test --test-concurrency=4 --test-reporter=spec` trên toàn bộ `tests/*.test.cjs`: 2471/2471, 0 fail, 0 skipped. Log ngoài repo tại `%TEMP%/RoadGuard-Crew-UI-20261128/functional-acceptance/mobile-alignment-regression-final.log`.
- `git diff --check` exit 0. Ba ảnh và báo cáo HTTP trong mục trên nằm tại `%TEMP%/RoadGuard-Crew-UI-20261128/functional-acceptance`. Chuỗi quyền luân chuyển chạy qua API QA; chưa đánh dấu hành trình Crew B hoặc G01–G05 là hoàn tất chỉ từ kết quả Node.
- Kiểm lại ở `b270d0c` với WIP Crew/Operator hiện hành. `npm.cmd run typecheck` exit 0. `node --test --test-reporter=dot` cho `dot-a-auth`, `package45-auth`, `crew-assignment-authority`, `crew-field-ux-01`, `fe-be-notifications`, `package6-drone-dataset-replay`, `package6-drone-journal` và `package6-drone-recovery-ui` trong `tests/`: 129/129, exit 0. Tái dùng full regression vì source trong lượt nối checkpoint không đổi.

## FIELD, NORMAL và FAST TRACK

- `HTTP_E2E_VERIFIED` API-147 NORMAL dưới quyền Supervisor, 201, quyết định `3a762d16-44a6-4549-9f57-5cff0b3492cc`. FAST TRACK dưới quyền PM, 201, quyết định `37427654-3109-45d3-8b0c-900e7b097f8c`. GET sau lệnh xác nhận `CONFIRMED`. Cả hai vẫn có H3 `INCOMPLETE / AFTER_ATTEMPT_BINDING_UNAVAILABLE` đúng với kết quả ở thời điểm lập hồ sơ. Evidence `api147-final-20261128.json`.
- `ANDROID_RUNTIME_VERIFIED` Hồ sơ hiện trường NORMAL và FAST TRACK đều hiển thị **Đã nghiệm thu** và chip **Sửa chữa: Đã nghiệm thu**. Evidence `api147-normal-final-android.png` và `api147-fasttrack-android.png`. FIELD đọc revision 2, trạng thái **Cần bổ sung** và khối lý do hiện hành. Evidence `field-supplement-current-android.png` và `supplement-revision2-readback.json`.
- `BE_CONTRACT_GAP` GPS riêng cho mỗi ảnh Crew và `locationProof` trong GET API-096, xem inventory. `BE_FIXTURE_BLOCKED` Chỉ đường với geometry WGS84 hợp lệ. Rà 87 nhiệm vụ và 5 defect QA chưa thấy đích hợp lệ trong quyền. Fixture ngoại phạm vi trả 403. Không thay tọa độ để làm test đạt.

## Operator

- `ANDROID_RUNTIME_VERIFIED` và `HTTP_E2E_VERIFIED` cho video-only. PM B tạo một nhiệm vụ QA trực tiếp `b2cb3dbe-abff-44a6-a8f4-d0c098b5f2aa`; Operator B nhận việc, chọn máy bay đủ điều kiện, lưu nháp và nộp MP4 trên Android. UI hiện **Đã gửi dữ liệu**. GET task/list/dataset đều 200. Task `SUBMITTED`, dataset `dcad5b87-49d1-4346-baa2-6c1c8e233f6f`, integrity `PASSED`, telemetry `MISSING`. GET file 200 `VERIFIED`. Evidence `operator-video-only-submitted-android.png`, `mobile-alignment-operator-video-only-readback.json` và intent gốc ngoài repo.
- MP4 tổng hợp 7.915 byte kiểm đường truyền và xác minh file. Quay DJI/4K thật, AI processing và inference `NOT_RUN`. Sandbox có 4 container API, SQL, MinIO, Mailpit. Readback `processingCounts: {}`, `assessmentId: null`.
- `LOGIC_TESTED` cho việc kiểm quyền trước phần PUT còn thiếu, giữ ETag gốc của lệnh, đối soát trước khi sửa `recordedAt`, giữ file và nháp khi gặp 422, tách receipt đã lưu khỏi GET readback. Đã gỡ state picker SRT trùng trong `app/(drone)/upload.tsx`; SRT vẫn tùy chọn.
- `ANDROID_RUNTIME_VERIFIED` multipart MP4 30.294.542 byte, 4 part. Một part được giữ trong ledger qua gián đoạn và force-stop. Sau khi mở lại, upload tiếp tới `VERIFIED`. Chưa có trace PUT từng part để kết luận part đã lưu không bị PUT lại. Evidence `alignment-operator-*`.
- `HTTP_E2E_VERIFIED` cho phản hồi bị mất sau commit dataset. Exact replay giữ hash body, hash Idempotency-Key và `If-Match`, trả cùng HTTP 201. GET xác nhận đúng một dataset, `44a2398d-b223-43ea-bd98-769cac8b06f5`. Evidence `alignment-operator-*`.
- `BE_FIXTURE_BLOCKED` cho Android với `422 survey_outside_warranty`. Task trực tiếp đã nộp không có plan ghim warranty. `SurveyV2PersistenceService.Dataset.cs:82` kiểm `recordedAt` qua `SurveyV2PersistenceService.Schedule.cs:12–39`, chỉ áp dụng khi task hoặc parent có plan với warranty. Plan mới cần segment set `PUBLISHED` theo `SurveyV2PersistenceService.cs:510–536`. Trên tuyến QA độc lập `466ae67d-cfd1-4f15-a3a6-1f47edd48822`, PM B gọi GET geometry 200 `LEGACY_INCOMPLETE`, GET segment sets 200 rỗng, POST preview 422 `geometry_metadata_incomplete`. Guard tại `GeometryWorkflowPersistenceService.cs:318–326`. Tuyến còn lại đã có plan và task đang dùng. Giữ scope của fixture cũ. Chưa tạo warranty, plan hoặc segment set để thử trên tuyến này. Evidence `mobile-alignment-warranty-scope-readback.json`.

## Reporter

- `ANDROID_RUNTIME_VERIFIED` trên tài khoản QA riêng. Đăng ký qua Android, nhận OTP qua Mailpit, xác minh vào Cổng phản ánh. Đăng xuất, yêu cầu đặt lại mật khẩu và đổi qua OTP. POST đăng nhập và GET `/me` với phiên mới đều 200, role `REPORTER`. Evidence `reporter-qa-after-otp-android.png`, `reporter-qa-reset-readback.json`.
- `LOGIC_TESTED` cho mapping lỗi đăng ký, OTP, reset và cooldown theo phạm vi từng bước. GET report lịch sử 200 với evidence `CAPTURE` và accuracy từ BE.
- `ANDROID_RUNTIME_VERIFIED` và `HTTP_E2E_VERIFIED` cho phản ánh mới `c22c82b0-26de-427d-8d49-541802690ad9`. GET chuyển từ 0 lên đúng một report khớp, một ảnh và có tọa độ. Evidence `alignment-reporter-current-{before-send,submitted}.png` và `alignment-reporter-current-readback.json`. Offline recovery dùng lại evidence trong `OFFLINE-REPORTER-VAULT-20261125-review.md`.
- `HTTP_E2E_VERIFIED` cho URL hết hạn. Exact replay sau TTL trả 409 `upload_part_urls_expired` và `renewalAllowed:true`. Key mới trên cùng upload session trả 200; PUT 200, complete 202, GET `VERIFIED`, bytes khớp. Evidence `alignment-reporter-url-expiry-readback.json`.
- `BE_CONTRACT_GAP` cho trường hợp BE đã lưu intent đăng ký nhưng gửi email lỗi 503. Điểm đối chiếu `IdentityOnboardingService.cs:103–120`, `IdentityOnboardingRepository.cs:469–481`, `ReporterRegistrationsController.cs:34–41,84`.

## Offline, cleanup và trạng thái cuối

- G01 và G03 có hai fixture offline trước đây, gồm force-stop, `UNKNOWN_OUTCOME`, exact retry và durable per-origin readback trong `CREW-FUNCTIONAL-ACCEPTANCE-20261128.md`. G02 giữ bằng chứng vault/restart từ 25–28/11. G04 `HARDWARE_VERIFIED` chưa chạy trên thiết bị thật, native acceptance gate giữ false. G05 từng role có bằng chứng lịch sử, chưa coi là E2E toàn bộ trên bundle mới.
- Dev Client Android: DB đang hoạt động thiếu header SQLite plaintext; 53/53 tệp vault kiểm được có header `RGLOCAL` v1. Bằng chứng SQLCipher/vault có restart, wrong key và kiểm tra integrity. Artifact legacy plaintext được bảo toàn. Emulator báo `SOFTWARE`; `NATIVE_ACCEPTANCE_VERIFIED=false`, TEE/StrongBox chưa được nghiệm thu. Evidence `alignment-devclient-at-rest-stat.json`.
- Offline Repair NORMAL fixture `4755fa5d-72d6-488e-8896-2c40e4ca1c59`: Crew A API-080 HTTP 200, `InProgress`, RepairItem `Assigned`, có binding và item rowversion, PM xác nhận plan hash trùng. GET item với Crew trả 403 trên route PM. Cần snapshot chính thức và receipt ký theo thứ tự assessment → start → finish trước khi chốt Android. Evidence `alignment-offline-repair-{authority-readback,qa-fixture,crew-a-readback}.json`.
- Handover 42A giữ trạng thái `LEGACY_REQUIRED / NEED_BE_CONFIRMATION`. Không có căn cứ gỡ route, decoder/recovery hoặc thành phần Offline dùng chung. Không chạy acceptance 42A.
- Git `main`, trước checkpoint tài liệu là `b270d0c`, ahead 12 và behind 0 sau fetch. Docker QA vẫn chạy image `develop-447093d`, GET `/health` 200. Metro 8081 trả `packager-status:running`; ADB `emulator-5554` có reverse 8081 và 18181. Dung lượng còn khoảng 2,62 GiB trên C và 5,80 GiB trên D. Evidence, logs, APK và DB nằm ngoài phạm vi stage.
