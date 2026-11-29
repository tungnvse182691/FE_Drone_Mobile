# Đồng bộ BE và Docker sandbox · 28/11/2026

Scope: BE local và container API thuộc `roadguard-crew-sandbox`. Mốc nghiệm thu là Git, SQL và HTTP sandbox. Owner duyệt rollout sau khi biết các thao tác ghi lịch khảo sát có thể bị giới hạn vì fixture chưa có bảo hành.

## Git và build

| Hạng mục | Trước | Sau |
| --- | --- | --- |
| BE `develop` | `b5c9091a73437e43553d86d139c5260533a5f640` | `447093ddd3b670c550359c61e9cfff41cef63377` |
| Origin `develop` và `deploy` | Tracking develop cũ `eb69676` | Cả hai xác minh live tại `dd64412bc9e1ce629d86c316e3300aa72e12e981` |
| BE so với origin/develop đã fetch | Ahead 15, behind 9 | Ahead 16, behind 0 |
| FE `main` | `302e4d4c8102602e9935ac625d8ba246ec72e48f`, ahead 10 | Cùng SHA |
| Web `tung` | `2e30b0e5c13c8886c3f0e9d5aa6e8ef331701a60`, ahead 238 | Cùng SHA |
| API tag | `develop-b5c9091` | `develop-447093d` |
| API image ID và manifest list digest | `sha256:a065908c05803f0129c55a352a37cbf7496e631b4ce167a65b605ce0277328a7` | `sha256:45b0c29ce12a4d8affba7b9b98689a2651b56ac0deab380e0193191dd29c4f34` |
| Container API | `ef29f1b8699b` | `3f26eec3924a` |

- Fetch refspec riêng cho `develop` và `deploy`. `git ls-remote` xác minh trước merge và sau rollout. Merge-base `6579f247295cafb8b3d72fdbe5999b5e6f439f3c`. Left/right log xác nhận 14 merge lịch sử và một commit seed Crew `de14374` ở phía local. Merge đã kiểm bằng `merge-tree`, có hai parent là BE trước và upstream, tree `1f2064300e3a02e757f424945314dd71ceb4d65a`. Diff từ BE trước gồm 143 file, +19.725/−355 dòng, `git diff HEAD^1 HEAD --check` đạt. Delta duy nhất của tree so với upstream là `deploy/fe-handoff/crew_sandbox_seed.py`.
- Ba artifact Operator untracked vẫn ở `D:/Do_AN_Drone/RoadGuardSystem-develop/deploy/fe-handoff/`, SHA-256 trước và sau merge trùng nhau.
  - `OPERATOR-SANDBOX-SEED-ACCEPTANCE.md` · `aba09aeb1c6ab3f62a2d0280f9d43281f39f231c625eb68db66dc0a802e57e3c`
  - `operator_sandbox_seed.py` · `3ece719a054cdc2b2c9562af06e51fc5a01e2eddcff3b38435a0a1b93c9fb8c1`
  - `test_operator_sandbox_seed.py` · `012bc09a7de02487477cff2bd9daced68fa39afeb10b32aad580b7cbc9a85dc1`
- Docker lưu ở `D:/Docker/DockerDesktopWSL/disk/docker_data.vhdx`. Free host trước C 3,60 GiB, D 6,29 GiB. Dự trù 4,2 GiB trên D gồm lớp publish lớn nhất từng quan sát 1,066 GB, allowance cho cả image khoảng 0,976 GB, context và backup, phần ghi tạm, dự phòng host 2 GiB. Free virtual WSL chỉ dùng để kiểm tra filesystem. D sau build 5,94 GiB, sau rollout 5,88 GiB. C sau rollout 3,59 GiB. VHDX từ khoảng 45,33 lên 45,73 GiB.
- Build một lần với `deploy/fe-handoff/Dockerfile.Handoff --target api --pull=false`, dùng SDK Docker 10.0.401 và runtime 8.0 sẵn có. Publish đạt, có cảnh báo analyzer. Image 975.718.824 byte, manifest nền tảng `sha256:5dea85bb3a77707bcda07fdf87ddc57f1462e0a2eeb72c91bac89c265680f312`. Image OCI labels ghi đầy đủ SHA local và upstream. Build log tại `D:/Do_AN_Drone/FE_AppMobile/.cache/be-docker-sync-20261128/api-build.log`.

## Docker, SQL, backup và rollback

- Compose được dựng từ chính 13 file trong label container trước rollout, theo đúng thứ tự. Working directory `D:/rg-be-d559/deploy/fe-handoff`. Chuỗi mở đầu `compose.yaml` + `compose.https.yaml`, qua các overlay sandbox và kết ở `.cache/offline-final-takeover/compose.backend-6579f24.yaml`. Thêm overlay `D:/Do_AN_Drone/FE_AppMobile/.cache/be-docker-sync-20261128/compose.api.yaml` với image và hai label revision. So sánh Compose JSON, cấu hình live, mount, healthcheck, host port, mạng và entrypoint đạt. Lệnh triển khai `up -d --no-deps --no-build --pull never --force-recreate api` với project và chuỗi file đã xác minh.
- API trên `127.0.0.1:18181` và TLS `127.0.0.1:18543`. SQL `6e95a9616e4a`, MinIO `99a901937ef1`, Mailpit `997c0c08f9e3` giữ ID, thời điểm khởi động và mount. Mount API cho state, key và TLS khớp trước/sau, cùng môi trường và binding của container. Các cờ `Handoff__Enabled`, `RoadGuardDatabase__InitializeOnStartup` và `RoadGuardDatabase__SeedDevelopmentUsers` là `false`.
- Backup SQL mới trong volume SQL tại `/var/opt/mssql/backup/crew-before-447093d-20261128T102855Z.bak`, 117.571.584 byte, khoảng 17:28 giờ Việt Nam. `BACKUP DATABASE … WITH COPY_ONLY, CHECKSUM` và `RESTORE VERIFYONLY … WITH CHECKSUM` đạt. Bản cũ `offline-before-b5c9091-20261127T020515Z.bak` cũng qua VERIFYONLY. Scope là kiểm tra backup, chưa restore thử. Backup nằm cùng storage Docker.
- SQL chỉ áp `20261128023637_SurveyWarrantySchedule`, từ 19 lên 20 migration, tiền nhiệm `20261126090000_ReporterRoutingMap`. SQL triển khai chép tương đương các thao tác `Up` ở EF 8.0.17 vào một transaction, có guard đúng DB, lịch sử và schema. Bản publish thiếu EF Design assembly nên dùng script DDL đã đối chiếu, không dùng startup migrate/seed. Lần chạy đầu rollback do SQLCMD chưa bật `QUOTED_IDENTIFIER` cho filtered index, xác minh schema và history vẫn ở mốc 19. Sau khi bật thiết lập này, diễn tập DDL + rollback đạt rồi mới commit. Hash script `22538215069d2f4923945d488a79ab5a0bc223b2b5774dc1e7efedc32c4109d5`.
- Schema sau migration có nullable `SurveyPlans.WarrantyId`, `SurveyPlanOccurrences` với rowversion, 3 FK có hiệu lực, check constraint thứ tự ngày và 3 index được kiểm tra, gồm unique filtered index. Không có backfill. 3 SurveyPlans cũ vẫn đủ, 0 Warranty, 0 occurrence. Count và SHA-256 trên dữ liệu cũ của 8 bảng khớp ở 3 thời điểm, trước migration, sau migration, sau rollout. Bảng kiểm gồm FieldInspectionTasks (87), FieldInspectionAssignments (87), FieldInspectionSubmissions (57), SurveyPlans (3), SurveyRequests (60), SurveyAssignments (66), SurveyDataVersions (35), Reports (39).
- Rollback trước các thao tác ghi dùng schema mới: tái tạo riêng API từ `develop-b5c9091` qua 13 file gốc, giữ volume. Image cũ vẫn có mặt và đã phục vụ `/health` cùng OpenAPI trên schema đã mở rộng trước lúc chuyển API. Sau khi có bản ghi dùng cột/bảng mới, cần đánh giá tương thích nghiệp vụ trước rollback image. Phục hồi SQL, nếu cần, là bước riêng vì restore có thể bỏ các ghi phát sinh sau backup. `Down` sẽ bỏ cột và bảng mới.

## Kiểm tra runtime

| Hạng mục | Bằng chứng sau rollout |
| --- | --- |
| API và phụ thuộc | Docker API, SQL, Mailpit healthy. `GET /health` 200, truy vấn SQL `SELECT 1` đạt, MinIO `/minio/health/live` và `/minio/health/ready` 200, Mailpit `/readyz` 200 |
| API readiness | `/ready` và `/health/ready` trước rollout 404. `/ready` sau rollout vẫn 404 như cấu hình hiện hành. `HandoffBootstrap.cs:45–64` chỉ map `/ready` khi bật Handoff. `Program.cs:124` map `/health`. Readiness trong lần nghiệm thu này dựa trên probe độc lập của SQL, MinIO, Mailpit và GET có xác thực |
| Live OpenAPI | 200, v3.0.1, 276 → 277 paths. Route mới `GET /api/v1/projects/{projectId}/ai-jobs/{jobId}/detections`. Swagger đã hiện `warrantyId`, `recurrence`, `occurrenceId` và metadata lịch |
| Crew | Login 200 role CREW. Hai GET task khớp đúng ID và giữ `InProgress` / `Submitted`. GET submission 200, 2 evidence, không có trường `locationProof` |
| Operator | Login 200 role OPERATOR. GET task 200 giữ `SUBMITTED`. GET datasets 200, 1 item. GET task của tôi 200, 5 items |
| Reporter | Login 200 role REPORTER. GET reports 200, 4 items ở trang đầu. GET một report hiện có 200 và khớp ID |
| Mobile | `.env.local` + `src/api/client.ts:99,129–144` xác định base `http://127.0.0.1:18181/api/v1`. ADB `emulator-5554` còn reverse `18181→18181`, `8081→8081`. Metro `/status` 200. Phạm vi kiểm tra Mobile chỉ gồm base, ADB reverse và Metro |
| AI | Gitlink `AI/roadguard-ai-engine` vẫn `308f0dcb4e7e77aa17b1b09f911c72c48350f6e3`, chưa initialize. Worker real AI opt-in tại `AiRealWorkerExtensions.cs:13–32`, chưa bật trong project hiện hành. `AiWorkerClient.cs:56–68` gọi `GET internal/v1/health`, bỏ proxy, yêu cầu payload `{"status":"ok"}`. Dockerfile AI pin CPU Torch và model FT95 SHA-256 `bc14e1f0378310640d0e04583982ebb377475211d6d42837f2db494e32ed95a0`. Worker health và inference NOT_RUN |

QA dùng đăng nhập riêng cho từng role, tạo session QA trong bộ nhớ của script và đọc fixture qua GET. Evidence JSON đã lọc tại `D:/Do_AN_Drone/FE_AppMobile/.cache/be-docker-sync-20261128/`: `before.json`, `backup.json`, `migration.json`, `rollout.json`, `after.json`. Không ghi token, mật khẩu, OTP, presigned URL hoặc nội dung media.

## Đối chiếu contract chỉ đọc tại upstream `dd64412`

Các đường dẫn source BE bên dưới nằm trong `D:/Do_AN_Drone/RoadGuardSystem-develop`. HTTP mutation nghiệp vụ và kiểm thử Handover 42A nằm ngoài vòng nghiệm thu này.

| Chủ đề | Kết quả và giới hạn |
| --- | --- |
| GPS riêng từng ảnh Crew | **BE_CONTRACT_GAP.** `RoadGuardSystem.DTOs/Inspections/FieldInspectionWorkflowDtos.cs:73–83`, `FieldEvidenceDeclaration` không có latitude/longitude/locationProof trên từng evidence và từ chối field ngoài schema. `FieldPositionProofInput` ở dòng 86 thuộc submission khi nối qua `FieldSubmissionInput` dòng 96–98. OpenAPI live xác nhận. GPS từng ảnh cần schema và read/write lineage riêng theo capture/evidence |
| GET submission locationProof | **BE_CONTRACT_GAP.** `GET /api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/submissions/{submissionId}` tại `FieldInspectionWorkflowController.cs:47–48` trả `FieldSubmissionView` ở `FieldInspectionWorkflowDtos.cs:166`. `FieldInspectionWorkflowRepository.cs:293–298` không project proof dù `FieldInspectionWorkflowRepository.Intake.cs:95–96` đã lưu. GET fixture trả 200, thiếu `locationProof` |
| API-147 | Live OpenAPI có `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/final-confirmation`. `RepairPackagesController.ConfirmFinal` dòng 46–58 và `RepairExecutionService.ConfirmFinalAsync` dòng 69–78 dùng `Idempotency-Key` và `If-Match` của item. `RepairWorkflowRepository.Producing.cs:764–771` chọn Supervisor ở NORMAL, PM ở FAST TRACK. Dòng 45–64 kiểm rowversion, accepted PM review đúng lineage và deadline clock ở NORMAL. Đối chiếu source và Swagger, chưa POST |
| Crew reassignment và notification | Live route là `POST /api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/reassign` tại `FieldInspectionWorkflowController.cs:19,39–40`. Handoff `deploy/fe-handoff/FE-WARRANTY-SCHEDULE-VALIDATION.md` ghi thiếu prefix dự án. `FieldInspectionWorkflowService.cs:19–20` kiểm role, `FieldInspectionWorkflowRepository.Business.cs:73–86` xử lý PM đổi Crew trực tiếp ở MEASURE_ONLY và 409 `field_submission_review_required`. Dòng 235 phát sự kiện `field.task.assignment_ended.v1`. `H6ProtectedNotificationRepository.Scope.cs:44` kiểm scope nhận. `FieldInspectionWorkflowRepository.cs:166` trả 403 `field_assignment_reassigned` với Crew cũ. Tìm literal tương ứng trong Mobile `app/` và `src/` chưa thấy xử lý riêng. Upstream đổi chữ ký helper dùng chung trong `FieldInspectionWorkflowRepository.Handover.cs`, nhánh direct reassignment truyền ngoại lệ, các caller mặc định giữ guard cũ. Không chỉnh tay và không chạy ca 42A |
| Operator video-only và bảo hành | `POST /api/v1/survey-tasks/{taskId}/datasets` tại `SurveyV2Controller.cs:242`. `SubmitDatasetRequestDto.cs:5–8` yêu cầu ít nhất một video, `SurveyV2Service.cs:206–223` chấp nhận `telemetryFileIds: []`, dây ghép telemetry tùy chọn. `SurveyV2PersistenceService.Dataset.cs:82,156` kiểm `recordedAt` và trả `MISSING` khi thiếu telemetry. Warranty chỉ pin khi có ID qua `SurveyV2PersistenceService.Schedule.cs:12–32`, nên task cũ không gắn bảo hành không bị guard ghi hình này chặn. Việc tạo kế hoạch, dời ngày và kích hoạt plan V2 theo `SurveyV2PersistenceService.cs:35,100–108,180–183` và `SurveyWarrantyPolicy.cs:28` có thể trả 422 `survey_warranty_required` với dữ liệu hiện tại. Đây là tác động QA đã được owner chấp nhận |
| Reporter OTP và reset | Swagger thấy `POST /api/v1/auth/reporter-registrations` cùng `/verify`, `/resend` tại `ReporterRegistrationsController.cs:25,44,55`. Reset ở `POST /api/v1/auth/reporter/password-reset/request` và `/confirm`, tương ứng 202 và 204 theo `ReporterPasswordResetController.cs:21–35`. Mobile hiện có các call tại `src/api/reporterApi.ts:92,117,138` và `src/api/reporterPasswordReset.ts:15,20`. Chưa gửi OTP hay đổi mật khẩu |
| Upload replay và URL hết hạn | Live Swagger có `POST /api/v1/uploads/{uploadId}/part-urls` và route Reporter tương ứng `/api/v1/reporter-evidence/uploads/{uploadId}/part-urls`. `UploadPersistenceService.cs:378–419` kiểm actor/scope, fingerprint, TTL session và TTL receipt. `UploadsController.cs:251–279` và `ReporterEvidenceController.cs:194–216` phân biệt 409 `upload_part_urls_expired` với session không còn upload được, reuse key khác fingerprint và multipart conflict. Receipt hết hạn và session còn hợp lệ trả `renewalAllowed: true`, `reason: receipt_expired`. Reissue có chủ đích dùng key mới cho cùng upload và tập part, retry chưa rõ kết quả giữ key gốc. Mobile có guard tại `src/api/uploadPartUrlRenewal.ts:50`. Commit `6579f24` đã có từ image trước. Chưa POST upload/replay trong rollout |

Không chạy full regression. Không fetch hay push thay đổi của FE/Web, không cập nhật FE/Web source, không reseed, không chạy thao tác kiểm thử 42A, không bật AI. Worklog và evidence phục vụ bàn giao local.

## Tiếp tục đồng bộ · 30/11/2026

Owner yêu cầu đồng bộ BE mới và Docker nếu cần. Scope lần này: merge bảo toàn lịch sử và thay riêng API sandbox; không triển khai nghiệp vụ FE/BE mới. Hai vòng tự review gồm compatibility/source và runtime/config/data/rollback; không phải review độc lập.

### Git và compatibility

- BE giữ branch `develop`: trước `a0494d9f73cff9c26d9848fb7eb9f345f9f63c84`, sau merge `94f3395791b89550884f9eb296dd8500d15a043a`. Parent thứ hai là upstream `976c6451364c45a8c8bb48d9b8040c64dab7ba96`, xác minh qua remote và fetch. `origin/deploy` được fetch riêng tới `60986565a54f0faacc7897adb5f77473bdcc4fd4`.
- Merge `--no-ff` sạch, giữ 18 commit local-only trước merge. Tree so với upstream chỉ khác `deploy/fe-handoff/crew_sandbox_seed.py`. Ba artifact Operator untracked phía trên giữ nguyên hash. Không push, đổi branch, reset, stash hoặc clean.
- Sáu commit upstream mới: `6a7c1c4`, `7dfa26d`, `dd38465`, `4c1f72c`, `6098656`, `976c645`. Thay đổi runtime liên quan: gợi ý report gần nhau cho PM, FIELD list/detail trả `taskCode` đã lưu và list hỗ trợ status/search, coverage trả tên actor/no-store, guard liên kết REPORT với defect đã nghiệm thu sửa xong. Thay đổi multipart là tài liệu/cấu hình mẫu; không chứng minh lỗi multipart runtime đã được sửa.
- Không có delta migration, dependency/csproj, Dockerfile, appsettings hoặc entrypoint so với BE trước merge. AI gitlink vẫn `308f0dcb4e7e77aa17b1b09f911c72c48350f6e3`, không initialize/build hoặc bật worker.

### Backup, build và rollout

- Trước build: C khoảng 4,95 GiB, D khoảng 4,64 GiB. Docker VHDX tại `D:/Docker/DockerDesktopWSL/disk/docker_data.vhdx`, trước build 50.133.467.136 byte. Dự trù 4,2 GiB theo publish layer lịch sử, image, backup/context/tạm và dự phòng host. Sau rollout C 5.312.266.240 byte, D 4.037.718.016 byte. Không xóa cache/image/APK/volume.
- Backup `COPY_ONLY, CHECKSUM`: `/var/opt/mssql/backup/crew-before-94f3395-20261129T185920Z.bak`, 124.911.616 byte. `RESTORE VERIFYONLY WITH CHECKSUM` đạt. Backup cùng storage Docker, chưa diễn tập restore; không coi là backup ngoài máy.
- Build API đúng một lần với `deploy/fe-handoff/Dockerfile.Handoff --target api --pull=false`, SDK/runtime cache hiện có; exit 0, có cảnh báo analyzer. Tag mới `roadguard-crew-sandbox-api:develop-94f3395`, 976.004.341 byte. Image ID/manifest digest `sha256:749b78fcab7311c1497cb453a692466ee5f70ec7566c23228bbef6981988718f`; platform manifest `sha256:c19c916438ca91923c5ea21598bec856071ef14307a74175958c9cb5df702f97`. OCI label source/upstream khớp SHA trên.
- Lấy đúng 15 compose file từ labels API đang chạy, giữ thứ tự, project `roadguard-crew-sandbox`, working directory `D:/rg-be-d559/deploy/fe-handoff`. Thêm file thứ 16 `.cache/be-sync-20261130/compose.api.yaml`; danh sách tuyệt đối đầy đủ nằm trong `after.json`. Lệnh API-only: `up -d --no-deps --no-build --pull never --force-recreate api`.
- Lượt rollout đầu tự rollback do script kiểm tra tìm schema Swagger `FieldTaskView`, trong khi tên published là `FieldTaskViewFact`. API mới đã healthy; đây là lỗi oracle kiểm chứng. Xác minh image cũ phục vụ healthy, sửa riêng lookup của script rồi rollout lại cùng image mới, không build lần hai. Lượt sau đạt các check.
- So sánh env, mount, ports, networks, healthcheck, entrypoint/cmd đạt; chỉ đổi image/revision labels. SQL/MinIO/Mailpit giữ container ID, StartedAt và mount. Handoff/init/seed vẫn false, AI vẫn tắt. Port API 18181 và Metro 8081 giữ nguyên.
- Image rollback còn giữ: `roadguard-crew-sandbox-api:develop-2c17e79`, ID `sha256:38212ac8e5920a8a30afcdfaf69b5d4ec5b9ddfae9b1572a46ab3fef3da75091`. Rollback bằng 15 compose file trước rollout, recreate riêng API, giữ volumes; đã thực thi thành công trong lượt rollback trên. Không có migration mới phải rollback. Restore SQL là thao tác riêng cần cân nhắc các ghi sau backup.

### Evidence sau rollout

| Kiểm tra | Kết quả và giới hạn |
| --- | --- |
| API/phụ thuộc | API healthy; `/health` 200, SQL `SELECT 1` đạt, MinIO live/ready 200 tại 19101, Mailpit readyz 200 tại 18126 |
| Readiness | `/ready` 404 do Handoff tắt; không báo route này PASS/200. Probe phụ thuộc và GET có auth đạt |
| Live OpenAPI | 200, paths 278 → 279, có GET possible-matches cho PM và `FieldTaskViewFact.taskCode`; evidence.coordinates, submission.locationProof/evidenceReferences vẫn có |
| Auth/contract | Crew A, Operator B, Reporter B login và GET `/api/v1/me` đều 200. FIELD detail taskCode khớp đúng SQL stored value, list 200. Reporter gọi route PM possible-matches bị 403 |
| Fixture Crew | GET task `4755fa5d-72d6-488e-8896-2c40e4ca1c59` giữ InProgress; `89e9b452-dc90-49ea-b29b-4aa1efd2bb21` giữ Submitted, submission 200/2 evidence/locationProof |
| Fixture Operator/Reporter | Operator task `0cc54aca-01b4-44ab-8525-f99b30e35c71` giữ SUBMITTED, 1 dataset, 7 assigned. Reporter B list 5 item ở trang đầu, detail 200 đúng ID |
| SQL preservation | 20 migration giữ nguyên, mới nhất `20261128023637_SurveyWarrantySchedule`. Count + SHA-256 dữ liệu 8 bảng trước/sau khớp: FieldInspectionTasks 101, Assignments 104, Submissions 63, SurveyPlans 3, SurveyRequests 62, SurveyAssignments 68, SurveyDataVersions 37, Reports 52 |
| Mobile kết nối | Metro status 200; ADB reverse read-only 8081→8081 và 18181→18181. Không điều khiển emulator hoặc thay dữ liệu Mobile |

Evidence đã lọc ở `D:/Do_AN_Drone/FE_AppMobile/.cache/be-sync-20261130/`: `before.json`, `backup.json`, `api-build.log`, `after.json`, `contracts.json`; script `operate.py`, overlay `compose.api.yaml`. Không commit cache/artifact/credential. Không mutation nghiệp vụ, không sửa FE runtime/Web, không chạy FE regression, không nghiệm thu Android/native/AI hoặc 42A. `NATIVE_ACCEPTANCE_VERIFIED` không đổi.
