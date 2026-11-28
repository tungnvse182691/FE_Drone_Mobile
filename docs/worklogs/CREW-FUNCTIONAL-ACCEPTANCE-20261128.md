# Crew functional acceptance — 28/11/2026

Mode: **IMPLEMENT_AND_SELF_REVIEW**. Đây là tự kiểm trong phạm vi owner giao, không phải review độc lập. Trạng thái: checkpoint FE đã kiểm chứng; **chưa nghiệm thu đầy đủ GPS server, toàn bộ ca Android riêng lẻ hoặc Android phần cứng**.

## Nguồn, môi trường và evidence

- Yêu cầu: attachment `7a7c07c6-f5a5-437f-8cd2-6e0a468575af/Pasted text.txt` và yêu cầu sửa màn trong `D:/Screenshots/Screenshot_1795846153.png`.
- FE baseline `c25693302010ff54d5505461dc8332960f18f54f`, branch `main`; có 5 commit local trước task. Bảo toàn WIP/artifact có sẵn.
- BE runtime pin `b5c9091a73437e43553d86d139c5260533a5f640`; remote develop đã đối chiếu tại `eb696760ae8a1d0717b3e54c85f72be7f89dcf93`. Không coi remote SHA mới là runtime đã deploy.
- Web read-only `2e30b0e5c13c8886c3f0e9d5aa6e8ef331701a60`.
- Emulator `emulator-5554`, Pixel 6 Pro, Android 14, 1440×3120, density 560; Dev Client hiện có, Metro 8081. API sandbox reverse 18181, MinIO 19101. Không build APK.
- Project QA `72f84201-c001-4000-8000-000000000001`; Crew `72f84201-a001-4000-8000-000000000008`; DB sandbox `RoadGuard_FE_acbbb8842bb34b3a9455852a4b4e207b`. Mutation qua workflow API/UI được owner cấp; SQL chỉ đọc.
- Evidence gốc: `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/functional-acceptance/` (gọi tắt **E/** bên dưới). Không commit script/credential/raw log/API artifact tạm.
- Mức kiểm: SOURCE_REVIEWED, LOGIC_TESTED, RUNTIME_VERIFIED (emulator), HTTP_E2E_VERIFIED, OFFLINE_LIFECYCLE_VERIFIED và HARDWARE_VERIFIED là các trục riêng. Không suy Android/HTTP từ Node tests.

## A. GPS và lý trình

### GPS riêng từng ảnh: BE_CONTRACT_GAP + WEB_MAPPING_GAP

FE giữ `captures[].coordinates` ở local draft; Camera lấy GPS lúc capture (`src/components/ViewFinder.tsx:207`, `src/api/crewFieldDraft.ts:20,353`). Gallery chỉ dùng metadata ảnh hợp lệ; không lấy tọa độ nhiệm vụ hoặc GPS lúc mở lại để điền. Không viết overlay lên byte ảnh đã hash/ký.

Đã đối chiếu BE DTO/controller/repository, Swagger đang chạy, các đường upload/file/evidence, signed offline schema và Web adapter. Tại runtime pin:

- `RoadGuardSystem.DTOs/Inspections/FieldInspectionWorkflowDtos.cs:74`: `FieldEvidenceDeclaration` không có GPS riêng từng ảnh.
- `:86`: `FieldPositionProofInput` có tọa độ quan sát và `ObservedChainageMeters`; đây không phải GPS từng ảnh.
- `:166`: `FieldSubmissionView` không trả `locationProof` hoặc GPS riêng từng evidence.
- `RoadGuardSystem.DTOs/Files/UploadCreateRequestDto.cs:5` và `FileMetadataResponseDto.cs:3`: không có đường metadata GPS từng ảnh qua upload/file DTO đã kiểm.
- FE mapping hiện hành tại `src/api/crewFieldDraft.ts:801`, `src/api/crewRepairDraft.ts:119` và signed schema `src/api/crewOfflineProtocol.ts:18` theo DTO hiện có. Không thêm field ngoài contract strict.
- Web `src/api/services/fieldTaskReadService.ts:5`, `fieldTaskService.ts:170` chưa map GPS riêng ảnh/proof readback; `src/pages/(pm)/field-tasks/MeasurementsTab.tsx:1748` có fallback tọa độ cố định. Đây là source Web, không được sửa trong task này.

Swagger evidence: E/`FieldEvidenceDeclaration-live-schema.json`, `FieldPositionProofInput-live-schema.json`, `FieldSubmissionView-live-schema.json`, `UploadCreateRequestDto-live-schema.json`, `FileMetadataResponseDto-live-schema.json`.

API Crew thực dùng (prefix `/api/v1/projects/{projectId}`):

- POST `/field-inspection-tasks/{taskId}/submissions` (API-095).
- GET `/field-inspection-tasks/{taskId}/submissions/{submissionId}` (API-096).
- GET `/field-inspection-tasks/{taskId}` (API-080).
- GET `/repair-packages/{packageId}/items/{itemId}/eligibility` (API-146).

Payload hợp lệ đã gửi chứa `evidence[{captureOriginId,fileId,purpose,checksumSha256,mediaType,capturedAt}]`; GET giữ quan hệ ảnh/hồ sơ và purpose. Không có trường contract để gửi `captures[].coordinates`. Vì vậy capture/upload/submit thành công **không chứng minh GPS từng ảnh đã đến server**.

Đề nghị BE: xác định DTO/write operation chính thức cho GPS nullable gắn từng `captureOriginId`/file, persistence và GET tương ứng; hỗ trợ tọa độ 0 hợp lệ, nguồn CAPTURE/metadata và dữ liệu thiếu. Nếu mở rộng signed offline schema phải có version/compatibility chính thức. Web map response thật và bỏ tọa độ fallback khỏi thông tin ảnh. Không triển khai các thay đổi BE/Web này trong task.

### Lý trình: đã gửi và lưu mét; GET chưa trả proof

FIELD `94a7f93d-99c5-4d11-a56c-529097ede0a8`, submission `671382fa-18b7-4f7e-9779-f247ac3e7260`: payload/proof `observedChainageMeters: 123.25`, route `394c2cde-d4ee-453a-af0c-f22dfdbf007c`, kind `POSITION_CHECKLIST`, checklist `ROUTE_CHAINAGE_MARKINGS_CONFIRMED`. SQL read-only xác nhận **123.25 m** cùng proof JSON; E/`chainage-persistence.txt`.

Luồng NORMAL dùng 123.25 m, FAST TRACK dùng 151.25 m, offline thứ nhất 125.5 m. Offline retry thứ hai giữ `UNKNOWN / No location proof declared`, không tự bù tọa độ/lý trình. FE không quy đổi sang km.

BE `FieldInspectionWorkflowRepository.Intake.cs:41,96,161,170` nhận/kiểm route và lưu proof; `FieldInspectionWorkflowRepository.cs:284` dựng GET measurements/evidence nhưng không đưa proof trở lại. **BE_CONTRACT_GAP**: API-096 chưa đủ để Web đọc lại lý trình quan sát. Không đánh đồng SQL persistence với GET readback hoàn chỉnh. Số nguyên/thập phân, dấu phẩy, trống, không hợp lệ, âm và route/segment mismatch có logic tests; không tuyên bố mọi biến thể đều đã nhập riêng trên Android.

GPS-01–07: capture có GPS, nhiều purpose, nháp/restart và supplement đã có runtime evidence. GPS-01/03/07 phần GET GPS từng ảnh còn bị contract chặn; GPS-02 missing GPS/0 hợp lệ có logic tests, chưa có đủ Android riêng từng biến thể. GPS-04 BEFORE/MEASUREMENT/AFTER có hồ sơ thật; GPS-05 metadata local qua offline restart có evidence; GPS-06 rev2 giữ 2 ảnh cũ + 1 ảnh mới, provenance còn nguyên.

## B. Fast Track và lỗi FE đã sửa

1. **FE_BUG:** checklist tại `field-review.tsx` chưa nhận policy thật, nên bỏ lỡ cảnh báo theo đơn vị/ngưỡng hiện hành. Nay đọc API-146 qua helper assigned eligibility, đối chiếu actor/session/environment, task version/assignment/package/item/binding/itemVersion; bỏ late response sau blur/session change. Đọc lỗi thì thông báo chưa đối chiếu được policy; không tự mở quyền sửa.
2. **FE_BUG:** `measurementDraftIssues` trước đây chỉ kiểm dimension/unit trống. Nay kiểm cặp đại lượng/đơn vị không rỗng nhưng sai theo BE: Area→AREA/m²; 5 loại chiều dài→LENGTH/mm,cm,m (trim/lowercase). Không đổi giá trị/đơn vị nhập để ép hợp lệ. Fixture test Area `M2` được sửa thành `m²` đúng BE, không giảm assertion.
3. **FE_BUG:** FIELD supplement chưa trình bày lý do quản lý hiện hành. Helper display-only buộc latest submission/assignment/lifecycle sau submission, đọc lại task trước khi hiển thị; không dùng reason cũ, mơ hồ cùng timestamp hoặc bị event mới thay thế. Không thay authority/submit contract.

Runtime: E/`ft-final-live-policy-checklist.png`, draft QA `9b840ab7-030e-40b0-8f08-05ebf0427bd0`, giá trị **23 mm** trong khi policy dùng **cm**; UI chỉ đúng lỗi đơn vị, ảnh và vị trí, bấm cảnh báo mở đúng sample. Giá trị/dụng cụ/phương pháp có sẵn được giữ. E/`ft-current-multiple-missing.png`, `ft-policy-unit.png`. Thay unit/value và cập nhật từng warning được thực thi trong screen tests; không dùng dev-state injection để tạo trạng thái UI không cho nhập.

### FT01–FT30: phạm vi evidence chính xác

`L` = LOGIC_TESTED trong targeted/final suite. `R nhóm` = có runtime checklist thiếu nhiều trường, **không phải** tái hiện riêng ca đó. Các dòng L vẫn cần Android riêng nếu owner yêu cầu nghiệm thu từng biến thể độc lập.

| Ca | Nội dung | Evidence và giới hạn |
|---|---|---|
| FT01 | Không số đo | L; R nhóm thiếu dữ liệu, chưa Android riêng |
| FT02 | Thiếu loại bắt buộc | L (required types 1–6); chưa Android từng loại |
| FT03 | Thiếu giá trị | L; chưa Android riêng |
| FT04 | Thiếu dụng cụ | L + checklist R nhóm; chưa ca độc lập |
| FT05 | Thiếu phương pháp | L + checklist R nhóm; chưa ca độc lập |
| FT06 | Thiếu đơn vị | L; UI chọn đơn vị có ràng buộc, không inject trống |
| FT07 | Sai đại lượng | L mới, nonempty mismatch bị chặn; không inject draft |
| FT08 | Thiếu lý do chưa đo | L; UNKNOWN có lý do được phân biệt với eligibility |
| FT09 | UNKNOWN | L; không tự biến UNKNOWN thành số hoặc eligible |
| FT10 | Âm/không hợp lệ | L NaN/Infinity/âm; chưa Android mọi biến thể |
| FT11 | Thiếu tọa độ quan sát | L + R nhóm; không lấy GPS ảnh/nhiệm vụ thay thế |
| FT12 | Thiếu lý do GPS | L; chưa Android riêng |
| FT13 | Thiếu BEFORE/MEASUREMENT | L + R; checklist ảnh, luồng bổ sung ảnh thật |
| FT14 | Ảnh chưa upload | L + runtime local→upload→VERIFIED |
| FT15 | Chưa VERIFIED | L; không coi Complete 202 là VERIFIED |
| FT16 | Thiếu đối chiếu vị trí | L + R nhóm; mở đúng form |
| FT17 | Sai ký hiệu tấm | L; chưa Android fixture tấm riêng |
| FT18 | Thiếu phân đoạn | L; chưa Android riêng |
| FT19 | Thiếu lý trình | L; bổ sung lý trình trong luồng thật, chưa ca âm riêng |
| FT20 | Sai route version | L + BE source; không sửa route fixture để ép lỗi |
| FT21 | Sai unit policy | L + R 23mm/cm, mở đúng editor |
| FT22 | Ngoài ngưỡng policy | L cập nhật warning theo 23cm→2cm; R eligible 5cm |
| FT23 | Policy sample không duy nhất | L mới; chưa Android duplicate sample riêng |
| FT24 | Điều kiện dừng chưa rõ | L mapping + BE source; không bịa quan sát |
| FT25 | Bắt buộc dừng | L mapping + BE source; không đổi policy để ép ca |
| FT26 | Chưa chứng minh bắt đầu | L execution reason/preconditions; chưa HTTP riêng |
| FT27 | Hết hạn | L + HTTP fixture cũ trả EXECUTION_EXPIRED/WINDOW_EXPIRED |
| FT28 | Authority/phân công | L guard + HTTP current authority denied sau execution; chưa mọi biến thể |
| FT29 | Policy không khả dụng | L screen failure/stale policy; không mutation policy |
| FT30 | Thiếu AFTER | L chặn trước POST: trống/sai purpose/no attestation/trước finish; R AFTER mới hợp lệ→attempt→PM ACCEPT |

Error mapping: đã kiểm current POLICY_/EXECUTION_ enums + unknown fallback, field errors, missing/blocking reasons và conflict/session guards bằng tests. HTTP thật có expired/current authority denied, success workflow và outage UNKNOWN_OUTCOME. Không tuyên bố đã cố tình tạo đủ HTTP 401/403/409/412/428/expired multipart URL trên emulator. Lỗi authority/policy không biến thành local hard validation hoặc tự cấp quyền.

## C. Crew E2E T01–T12

Fixture đầy đủ ở bảng dưới, chung project QA nêu trên. HTTP readback lưu E/*.json, screenshot E/*.png. API-095/096 là đường hồ sơ, API-146 là eligibility; repair start/finish/attempt/review qua workflow repair package hiện có, không bypass precondition.

| Ca | Fixture | Kết quả và evidence |
|---|---|---|
| T01 GPS ảnh | FIELD `94a7f93d-99c5-4d11-a56c-529097ede0a8` | Local capture GPS có; server GPS BLOCKED contract; A nêu DTO/API chính xác |
| T02 Camera E2E | FIELD trên; NORMAL/FT dưới | RUNTIME + HTTP upload/VERIFIED/submission; E/`camera-measurement-local-gps.png`, `camera-submitted-android.png`, `camera-submission-readback.json`; GET không trả GPS ảnh |
| T03 Lý trình | FIELD trên; NORMAL/FT | 123.25/151.25m payload→SQL; GET proof BLOCKED; E/`chainage-persistence.txt` |
| T04 Validation | draft `9b840ab7-030e-40b0-8f08-05ebf0427bd0` | Policy thật nối vào editor; tests chống late/stale; E/`ft-final-live-policy-checklist.png` |
| T05 Matrix | draft trên + FT mới | Bảng FT01–30 phân biệt L/R/HTTP, chưa Android riêng mọi ca |
| T06 Thiếu nhiều mục | FT mới `365a13cf-43e7-47b9-8114-721f47f7e10a` | R checklist nhiều lỗi; chọn warning đúng editor; screen tests cập nhật từng lỗi, không mất draft |
| T07 Error mapping | draft cũ/FT mới/offline retry | L enum/status guards; HTTP expiry/authority/outage; không claim đủ mỗi HTTP error |
| T08 FIELD | `94a7f93d-99c5-4d11-a56c-529097ede0a8` | 5cm + BEFORE/MEASUREMENT→rev1→SUPPLEMENT→rev2→PM CONFIRM 201; task Completed; E/`supplement-confirm-readback.json` |
| T09 NORMAL | `a8ed2e80-0f94-4699-b5ed-f2684e45fe6f` | BEFORE→assessment→approved plan→start→finish→AFTER→submission→1 attempt→PM ACCEPT 201; E/`normal-accepted-readback.json`, `normal-pm-accepted-android.png` |
| T10 FAST TRACK | `365a13cf-43e7-47b9-8114-721f47f7e10a` | Policy 0–10cm, thực 5cm; eligible→start→finish→AFTER mới→1 attempt→PM ACCEPT 201; E/`ft-current-eligible.png`, `ft-accepted-readback.json` |
| T11 Supplement | FIELD trên | Reason hiện hành trên Android; rev2 `1025033c-5d47-46bd-aaa9-67c5c11e28ce`, giữ 2 cũ+1 mới; PM CONFIRM; E/`supplement-reason-android.png`, `supplement-revision2-readback.json` |
| T12 Chỉ đường | 82 tasks/5 QA defects đã dò | Thiếu tọa độ được hiển thị đúng. Valid Google Maps route **NOT_RUN / BE_FIXTURE_BLOCKED**: defectTarget null, Geometry NULL; không SQL seed/fake point |

NORMAL package/item/binding: `e45bb3c7-91c0-4697-a009-4050f81408c1` / `ce855674-c849-40c3-b854-5cb22e32779e` / `efc4f0c3-005b-41f4-a9c5-991bd7df505e`. Submission `4c4139bc-3751-4f04-844f-178b36fa48e8`, attempt `f75ae8bc-2084-48c4-828b-53b193bf99e9`.

FAST TRACK package/item/binding: `f5d5a964-42de-428c-b114-4fcf6657de18` / `6b567c3e-d8bf-40ea-9a61-c77cf8994b58` / `c63fd957-0306-42b4-8633-a577c53dff1a`. Policy `ef8d6335-8517-48c9-ac0e-60d307b338e4` không sửa. Submission `32b13299-2647-4b12-a52e-536a759b3262`, attempt `df72e851-0acc-440b-b786-144644594c67`.

**Readback cần BE xem lại:** cả NORMAL/FT task Completed, item Reviewed, attempt review ACCEPT; nhưng GET submission còn `readiness: INCOMPLETE`, `missingReasons: [AFTER_ATTEMPT_BINDING_UNAVAILABLE]`, item result còn `REPORTED_AWAITING_REVIEW`. Giữ ACTUAL này; không suy READY/PUBLISHED từ PM ACCEPT, không đổi UI để che response. Chưa kết luận root cause BE từ kết quả này.

T12 source BE pin: `FieldInspectionWorkflowRepository.cs:260` cần geometry point; `Defects/CandidateDecisionRepository.cs:194` tạo Reporter defect với geometry null. Đã dò controller/service/repository và producer DetectionReviewPersistenceRequest, chưa có đường hợp lệ trong sandbox để bổ sung geometry fixture. Cần fixture defect có point WGS84 thật hoặc supported workflow cung cấp nó.

### UI màn trong ảnh owner gửi

Chỉ sửa `app/(crew)/report-defect.tsx`: token có sẵn, giữ logo/dock/navigation/permissions. Tên nhiệm vụ ưu tiên hơn ID, nhóm tuyến/lý trình/tọa độ, giảm banner, bỏ ghi chú chỉ khi trùng hoàn toàn tiêu đề, CTA hồ sơ rõ hơn, back action nhẹ hơn. Notes khác tiêu đề vẫn hiện; tọa độ 0 vẫn hiện. Không đổi API/business.

- Before: `D:/Screenshots/Screenshot_1795846153.png`.
- After: E/`report-defect-final-after.png`, đúng task `ce4ba53e-47fa-4f01-aec6-77ee1e4beaa8`.
- Đã kiểm scroll/footer/Back/dock và font 130%; E/`report-defect-font130-ready.png`, `report-defect-font130-footer.png`. Đã phục hồi font_scale=1.
- Motion dùng press feedback/transition hiện có; không dependency/animation trang trí mới.

## D. Năm nhóm Offline

| Nhóm | Đã kiểm/PASS thực tế | Giới hạn và phần thiếu |
|---|---|---|
| G01 Crew Signed Offline | Hai fixture riêng; lưu ảnh/GPS/số đo offline, force-stop/restart, restricted inventory, online session/authority, manual send, durable per-origin readback | Không flip native gate; không gọi toàn bộ signed-offline production acceptance |
| G02 SQLCipher & Media Vault | Draft/media/GPS qua restart, ảnh mở lại, 178 targeted recovery/vault/upload tests kiểm scope/isolation/recovery; không xóa dữ liệu | Source + emulator không chứng minh full at-rest encryption/TEE; originals plaintext lịch sử vẫn giữ |
| G03 Recovery/upload/idempotency | Outage thật trước send→UNKNOWN_OUTCOME→force-stop→reconcile→exact retry→0 pending; SQL đúng 1 submission; file VERIFIED, receipt durable | Chưa fault-inject mid-large-part hoặc mất response sau server commit; expired URL/renewal và nhiều race chỉ LOGIC_TESTED |
| G04 Native/device security | Kế thừa native Dev Client/emulator interoperability checkpoint hiện có; signed batches server nhận; giữ `NATIVE_ACCEPTANCE_VERIFIED=false` | **ANDROID_HARDWARE_NOT_VERIFIED**: emulator SOFTWARE không chứng minh OPPO/TEE/StrongBox; không build hoặc thay key |
| G05 Crew/Operator/Reporter | Crew workflows mới như C; Operator/Reporter kế thừa Android evidence 25/11 + fresh HTTP GET 200 ngày 28/11 | Không coi readback lịch sử là current full role E2E; Reporter trước đó chỉ gián đoạn storage, API loopback vẫn available |

Offline fixture 1 `301f1181-990c-4879-ae87-545df73c6789`: batch `6c5b780c-28ff-4f2b-861d-3d9ee5afdac6`, submission `d18219f4-d2ef-4f92-9858-3eeed7f0a1ba`; ACCEPT/START/SUBMISSION COMMITTED durable=true; file `d5918744-58f9-4aeb-89ac-9e7b2f30e0e2` VERIFIED 30675 bytes. E/`offline-accepted-readback.json`, `offline-photo-gps-restored.png`. Chỉ remove reverse ở ca đầu không chứng minh outage vì socket cũ; không dùng ca này làm proof failed-send.

Offline fixture 2 `9b500a0b-62d8-40a3-af72-b2c4744d5279`: remove reverse 18181 + reconnect ADB; phục hồi chỉ Metro 8081, device connect18181 bị từ chối. Send tạo UNKNOWN_OUTCOME, 1 pending; cold restart giữ inventory; phục hồi API/session→reconcile→manual exact retry. Batch `5181f7e7-db7f-495d-a7cf-8194313f8755`, submission `075744cb-1602-486d-bfa5-5f63fad2a440`. Per-origin COMMITTED/durable=true, SQL count1, 1 verified file. E/`offline-retry-unknown-outcome.png`, `offline-retry-cold-owned-inventory.png`, `offline-retry-queue-confirmed.png`, `offline-retry-accepted-readback.json`, `offline-retry-accepted-readback-persistence.txt`.

Offline `evidence.fileId=null` là declaration đã ký; mapping file thật qua `origin.admission.captures`, không sửa signed payload để điền fileId. GET `/offline/batches/{batchId}`, `/offline/origins/{originId}` và submission/file readback được đối chiếu riêng; không lấy batch HTTP200 làm ACK mọi item.

Operator: survey task `39281596-df73-4c98-8aaf-7c2c5f30b0be` SUBMITTED, dataset `e4d79fdb-4170-4b02-b78e-547e627da3ae` integrity PASSED; historical MP4 QA 7915 bytes. Reporter: report `6deb93e9-7e12-4102-acde-fe68e799c769`, file `4c8cf2f6-e90d-4781-8831-9d75e7a79212`, source CAPTURE, GPS 37.4219983/-122.084 accuracy5. Fresh GET200 bằng đúng operator-b/reporter-b, E/`roles-historical-fixture-current-readback.json`. Evidence Android gốc ở `.cache/offline-session-20261124/`, worklogs `OFFLINE-OPERATOR-VAULT-20261125-review.md`, `OFFLINE-REPORTER-VAULT-20261125-review.md`.

## E. Verification checkpoint

Chạy trên source cuối trước commit; sau đó chỉ ghi Markdown/stage/commit, không sửa runtime source:

- `npx tsc --noEmit`: exit0; E/`typecheck-final.log` rỗng.
- Targeted functional **189/189 PASS**: `node --test tests/owner-feedback.test.cjs tests/crew-fasttrack-editor-policy.test.cjs tests/crew-fasttrack-online.test.cjs tests/crew-fasttrack-eligibility-read.test.cjs tests/crew-position-proof.test.cjs tests/crew-g03-fasttrack.test.cjs tests/crew-after-camera-guidance.test.cjs tests/t06b.test.cjs tests/t06c.test.cjs tests/crew-field-supplement-reason.test.cjs tests/crew-defect-evidence-navigation.test.cjs`; E/`targeted-final.log`.
- Targeted recovery **178/178 PASS**: `node --test tests/crew-g02b-recovery.test.cjs tests/final-crew-recovery.test.cjs tests/crew-media-vault.test.cjs tests/offline-media-access.test.cjs tests/offline-storage-durability.test.cjs tests/package6-drone-files.test.cjs tests/reporter-media-vault.test.cjs tests/reporter-upload-expiry.test.cjs tests/reporter-photo-gps.test.cjs tests/reporter-explicit-recovery.test.cjs tests/crew-offline-field.test.cjs tests/crew-offline-qa-gate.test.cjs`; E/`recovery-targeted-final.log`.
- Full cuối **2447/2447 PASS**, exit0, fail/cancelled/skipped/todo=0, 298265.62ms: `node --test --test-concurrency=4 tests/*.test.cjs`; E/`full-regression-final.log`. Không chạy full sau từng ca nhỏ.
- `git diff --check`: PASS. Secret/privacy scan additions + new files PASS; global runtime UI scan icon/UD06 không có match. Không xuất credential/key/signed URL trong báo cáo.
- Android/HTTP/offline: chỉ các workflow/case ghi cụ thể ở trên. Thiết bị Android thật: NOT_RUN.

## F. Git và commit

- Giữ branch `main`; fetch `origin/main` trước chốt gate, baseline ahead5/behind0, remote không tiến lên.
- Commit UI `f47e92d`: `fix(crew): refine task defect information layout`.
- Commit functional `ca8191d`: `fix(crew): apply current policy to draft feedback and supplement reasons`.
- Sau hai commit source: ahead7/behind0; worklog này là checkpoint tài liệu kế tiếp, SHA cuối ghi trong handoff chat/Git history. Full suite trên combined source cuối trước cả hai commit; không đổi runtime source sau suite.
- Tracked source thuộc task đã commit; các artifact/untracked cũ được bảo toàn. Không coi working tree sạch hoàn toàn khi vẫn còn artifact untracked.
- Stage explicit file task; không stage `.cache`, APK, `.cxx`, build, DB, QA log, worklog Offline untracked cũ hoặc artifact ngoài scope.
- Push: **NO**. Không switch/reset/clean/stash, không tạo clone/worktree/ổ R.

## G. Còn thiếu, không coi là DONE toàn bộ

- BE: đường nhận/lưu/GET GPS nullable riêng từng ảnh; GET locationProof/lý trình. Web: map metadata thật, bỏ fallback tọa độ ảnh. Cần contract rồi mới triển khai mapping FE tương ứng.
- BE/readback: điều tra `AFTER_ATTEMPT_BINDING_UNAVAILABLE` sau PM ACCEPT ở NORMAL và FAST TRACK; chưa có authority để sửa BE trong task.
- Fixture: defectTarget geometry point hợp lệ để nghiệm thu Chỉ đường; không fake/SQL seed.
- Verification: Android riêng các biến thể FT ghi L ở bảng, HTTP error injection còn thiếu, upload mid-part/lost response sau commit/expired URL thực tế; current role E2E đầy đủ Operator/Reporter chưa chạy lại. Đây là acceptance pending, không gán tất cả thành BE blocker.
- Hardware: OPPO thật để kiểm key persistence qua restart/process death, hardware security level/TEE/StrongBox theo thiết bị, native signer/registration/SQLCipher/vault/recovery theo gate. Giữ native flag false đến khi có evidence và approval đúng quy trình.
- Không phát hiện thêm lỗi FE có proof chưa sửa trong đường đi đã thực thi; không suy ra mọi ca chưa chạy đều PASS.

## H. Xác nhận scope

Không sửa/mở lại/loại bỏ 42A, không điều tra ANR Handover. Không sửa BE/Web/rule/skill/dependency/native config, không hạ security/policy/authority, không flip native acceptance. Không uninstall/pm clear/xóa DB/key/journal/draft/media/pending. QA records tạo/nộp qua workflow được giữ để readback. Không push.
