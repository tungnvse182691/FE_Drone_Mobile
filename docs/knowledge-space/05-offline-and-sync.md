# 05. Cơ chế Offline & Đồng bộ (Offline and Sync)

> Cập nhật: `2026-12-14` · [Baseline](00-README.md#1-baseline-và-authority). `SOURCE_VERIFIED`; evidence theo từng ca tại [08](08-testing-and-acceptance.md). `NATIVE_ACCEPTANCE_VERIFIED=false`.

## 1. Kiến trúc phân tầng dữ liệu cục bộ

RoadGuard tách rạch ròi giữa **nháp cục bộ (local draft)**, **ý định lệnh (journal intent)**, **byte lệnh bất biến (immutable wire command)**, **hàng đợi upload** và **biên nhận máy chủ (durable receipt)**:
- **Local draft:** Lưu số đo, mô tả và tham chiếu media theo workflow. SQLCipher bảo vệ bản ghi cục bộ. Local Media Vault bảo vệ tệp media đã được đưa vào kho. Thay đổi nháp không tự gửi request.
- **Offline session & Cross-session recovery:** Mỗi bản ghi journal gắn cố định `QueueIdentity` (`actor`, `role`, `environment`, `scope`, `partition`). Khi đăng xuất hoặc tắt đột ngột app (`force-stop`), **hàng đợi pending không bị xóa**. Sau khi đăng nhập lại, recovery chỉ được phép tiếp tục khi khớp đúng actor/role/environment/partition, kiểm xác nhận phiên, đăng ký và thẩm quyền theo workflow Crew đang tiếp tục ([src/api/crewOfflineDevice.ts](../../src/api/crewOfflineDevice.ts)).

Crew signed offline và Operator local draft là **hai cơ chế khác nhau**. Read cache/draft không cấp quyền server; SQLCipher/Vault không tự chứng minh đã ký/gửi/ACK. Không dùng chip “Sẵn sàng offline” thay các precondition thực tế: phiên/binding, snapshot/enrollment, native gate và dữ liệu đã tải phải hợp lệ theo từng workflow.

---

## 2. Chu trình chuẩn bị Offline (Enrollment · Snapshot · Time Anchor)

1. **Đăng ký thiết bị (`API-116`, [src/api/crewOfflineDevice.ts](../../src/api/crewOfflineDevice.ts)):**
   - Sinh `deviceId` (UUID ứng dụng riêng, không dùng Android Hardware ID) và cặp khóa P-256 (`signingPublicKey`, `encryptionPublicKey`, hai cặp khóa phải khác nhau).
   - Gửi `POST /projects/{projectId}/offline/devices` kèm `Idempotency-Key`, sau đó bắt buộc đối chiếu lại bằng `GET /devices/{registrationId}` (`reconcileDeviceIntent`) trước khi coi thiết bị đã sẵn sàng.
   - Thu hồi thiết bị (`API-118`) là lệnh chủ động có lý do, không bao giờ tự gọi khi đăng xuất.
2. **Tải Snapshot công việc (`API-127` / `API-128`):**
   - Gửi `POST /projects/{projectId}/offline/snapshots` gắn `deviceRegistrationId` và `taskId`, đối chiếu `assignmentHash`, `contentHash`, `taskVersion` và nhánh `repair` (`packageId`, `itemId`, `bindingId`, `itemVersion` riêng biệt với `taskVersion`).
3. **Server Time Anchor (`POST /projects/{projectId}/offline/time-anchors`, [src/api/crewOfflineTimeAnchor.ts](../../src/api/crewOfflineTimeAnchor.ts)):**
   - Ngay sau khi tải snapshot với thiết bị hợp lệ, app lấy mẫu đồng hồ đơn điệu (`SystemClock.elapsedRealtime()` + `Settings.Global.BOOT_COUNT`) và trao đổi mốc thời gian với BE.
   - Khi Crew thực hiện `NORMAL START`/`FINISH` lúc mất mạng trong cùng chu kỳ boot (`ANDROID_BOOT_COUNT` khớp và `elapsedRealtime` tăng đơn điệu), app đính kèm `signedObservation` (schema 2).
   - Nếu máy đã khởi động lại (boot count tăng) mà chưa làm mới anchor, app fallback an toàn về schema 1 (`METADATA_MISSING`, `originalTimeVerified=false`) thay vì bịa thời gian. Evidence `TIME_ANCHOR_ANDROID_PASS` trên emulator API 34 ngày 30/11 được giữ tại 08.

---

## 3. Durable Journal, Idempotency & Signed Sync (`API-130`)

Triển khai chính tại [src/offline/crewSignedSync.ts](../../src/offline/crewSignedSync.ts) và [src/api/crewOfflineWorkflow.ts](../../src/api/crewOfflineWorkflow.ts):

```mermaid
stateDiagram-v2
  [*] --> PREPARED: Ký canonical manifest + lưu SQLCipher
  PREPARED --> IN_FLIGHT: CAS trước khi POST (giữ nguyên body & Idempotency-Key)
  IN_FLIGHT --> RECEIVED: Nhận HTTP response từ BE
  IN_FLIGHT --> UNKNOWN_OUTCOME: Lỗi truyền tải hoặc đánh dấu khi phục hồi
  UNKNOWN_OUTCOME --> IN_FLIGHT: Đọc origins/mapping rồi exact replay cùng body & key
  RECEIVED --> RECONCILED: GET batch/origin readback khớp per-item durable ACK
```

- **Định dạng ký số bất biến:**
  - Ký trên canonical manifest (UTF-8, tiền tố `roadguard.h5.direct-sync.v1\0`, danh sách `descriptors` sắp theo `OriginId.ToString("N")`, hash SHA-256 chữ thường).
  - Thuật toán: **ECDSA P-256 (`SHA256withECDSA`)**, public key SPKI DER Base64 (91 byte), chữ ký chuẩn **IEEE P1363 64 byte** ([StrictP256.java](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/StrictP256.java)).
  - Không bao giờ dùng `JSON.stringify` tùy tiện hoặc chữ ký DER trực tiếp lên wire.
- **Chống replay & xử lý `UNKNOWN_OUTCOME`:**
  - Mọi lệnh ghi offline đều ghi durable journal trước khi gọi HTTP.
  - Khi mất kết nối hoặc tiến trình dừng trước khi ghi nhận kết quả, lần phục hồi xử lý cả lệnh còn `IN_FLIGHT` và lệnh `UNKNOWN_OUTCOME`. Luồng đối chiếu origin, mapping hoặc receipt theo loại lệnh. Khi cần replay, giữ nguyên **`body` và `Idempotency-Key` đã lưu**.
- **HTTP 200 chưa phải ACK toàn bộ:**
  - Phản hồi `POST /sync` trả trạng thái từng phần tử (`COMMITTED`, `REPLAYED`, `PENDING_DEPENDENCY`, `STALE_SNAPSHOT`, `CONFLICT`). App bắt buộc gọi `GET /batches/{batchId}` (`API-115`) để đối soát `durableAcknowledgment` từng `originId` trước khi chuyển sang `RECONCILED`.
- **Recovery và current rights:** Bản ghi cũ bất biến không cấp quyền mới. Kiểm actor/role/environment/partition/session confirmation/device registration/revocation và assignment hiện hành trước/sau các await; đổi phiên không tiếp tục lệnh của actor cũ. Conflict/stale snapshot/409/412/428 cần đọc lại đúng resource/version và xử lý theo contract, không đổi key/body của lệnh cũ để ép replay thành công. Task/eligibility ETag không phải RepairItem rowversion.

---

## 4. Upload Recovery & NORMAL Offline Closeout

- **Upload Admission & Resume ([src/api/crewOfflineAdmission.ts](../../src/api/crewOfflineAdmission.ts)):** Khi một item trong batch trả `PENDING_DEPENDENCY` (`evidence_upload_required` / `evidence_verification_pending`), app tự tiếp tục tải ảnh từ Local Media Vault qua phiên upload có gắn `captureOriginId` và checksum thật, sau đó gửi lại đúng byte batch ban đầu để BE hoàn tất admission.
- **NORMAL Offline Closeout:** Ca QA trong worklog ký assessment/start/finish ngoại tuyến, đồng bộ, tải ảnh `AFTER` và nộp hồ sơ sau sửa. Luồng đã được xác minh trên fixture đó: Crew sync → PM duyệt (`ACCEPT`, `Reviewed`) → Supervisor xác nhận cuối (`Confirmed`) → Mobile hiển thị lần lượt `Đã gửi hồ sơ` → `Hồ sơ đã được chấp nhận` → `Đã nghiệm thu`. Evidence `NORMAL_OFFLINE_CLOSEOUT_PASS` được giữ tại 08.
- **FIELD/MeasureOnly mới (`d8bfaf5`):** Pixel API 34 + Docker 3886427 + QA provider; offline nhận/bắt đầu, lưu số đo **2.5 cm** và BEFORE, ký → online admission/upload/sync → restart/readback. Cả **FIELD_ACCEPT, FIELD_START, FIELD_SUBMISSION** đều `COMMITTED` và `durableAcknowledgment=true`. Đây là thành công cụ thể của fixture đã chạy, không phải mọi nhiệm vụ/thiết bị.
- Readback hồ sơ trên giữ số đo nhưng **readiness=INCOMPLETE, missingReasons=LOCATION_UNKNOWN** do locationProof=null. Đây không phải lỗi đồng bộ, không phải PM nghiệm thu và không tự chứng minh thiếu vị trí luôn cấm nộp. Lựa chọn “Chưa xác định” đã bỏ khỏi UI tại `022c3d4`; UNKNOWN/null lịch sử vẫn xử lý thiếu proof. Xem [worklog Crew](../worklogs/CREW-TERRAIN-UI-20261203.md), mục offline/runtime và vị trí.
- **FastTrack** còn yêu cầu policy revision/API-146 + package/item/binding/itemVersion và preconditions thật; server quyết định eligibility. **MEASURE_ONLY** chỉ đo, không chạy repair; **NORMAL** dùng repair context riêng. Một ca FIELD ký/gửi thành công không cấp acceptance cho toàn bộ các nhánh.

### FastTrack: đối soát thời gian và nghiệm thu theo chứng cứ

- **Crew thực hiện và gửi hồ sơ.** Mobile đọc `itemVersion`, lượt nộp và hồ sơ hiệu lực từ API-080. Ảnh AFTER phải được máy chủ xác minh trước khi nộp hồ sơ. `durableAcknowledgment` xác nhận thao tác ký đã được đồng bộ. Trạng thái nộp hồ sơ, PM chấp nhận và PM xác nhận đóng được hiển thị theo kết quả riêng của máy chủ.
- **V1 (`FT_SIGNED_EVIDENCE_REVIEW_V1`).** START và FINISH ký ngoại tuyến phải được tiếp nhận trong thời hạn ủy quyền gốc. PM xác nhận đã xem chứng cứ, hiểu giới hạn xác minh giờ gốc, đã kiểm ảnh AFTER và đã kiểm thời hạn ủy quyền.
- **V2 (`FT_RECONCILED_EVIDENCE_REVIEW_V2`).** Máy chủ đối soát hai hướng online/offline và trường hợp FINISH ký được tiếp nhận muộn nhưng khai báo hoàn thành trong hạn. START lần đầu đến sau hạn, mốc khai báo mâu thuẫn hoặc FINISH online ngoài hạn vẫn do máy chủ từ chối theo contract. PM cần thêm xác nhận ngoại lệ thời gian. Hai mốc online dùng quy trình duyệt chuẩn. Mobile dùng `offlineReview` và `reconciledReview` để đọc điều kiện và quyết định, đồng thời đối chiếu lượt nộp, hồ sơ hiệu lực và phân công hiện tại.
- **Giới hạn thời gian.** Chữ ký, Time Anchor và thời điểm máy chủ tiếp nhận là dữ liệu đối soát. Khi máy chủ trả `originalTimeVerified=false` hoặc `executionTimeCompliance=NOT_VERIFIED`, Mobile giữ trạng thái giờ thi công gốc chưa được xác minh. Bản ghi gửi lại giữ nguyên body, phiên bản và Idempotency-Key gốc.
- **Mức kiểm chứng G01.** Source BE xác nhận contract V1/V2. Ubuntu trả API-080 với các trường đối soát và API-146 cho binding tương ứng. Nghiệm thu PM review, final-confirmation và Signed Offline xuyên suốt trên thiết bị cần hồ sơ QA được ủy quyền và signer đáp ứng policy của môi trường.

---

## 5. Giới hạn Handover 42A (`OUT_OF_SCOPE`)

- Theo ma trận Crew ([01_Crew-Screen-API-Matrix.md](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md)), **Mobile đã ngừng luồng export/import Handover 42A từ ngày 28/11/2026**.
- Handover 42A **không thuộc phạm vi nghiệm thu hiện tại** và không được tuyên bố hoàn tất. Các reader đọc bằng chứng 42A lịch sử (`grants`, `packages`, `artifacts`) chỉ tồn tại để tương thích dữ liệu cũ khi có grant và phạm vi thiết bị gốc.

Phạm vi kết quả được ghi trong [worklog NORMAL và Time Anchor](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md). Nghiệm thu riêng của FIELD, Fast Track và OPPO phải dùng evidence tương ứng.

## 6. Operator offline: cache/draft/manual resume

### Chu trình và authority

1. **Trước mất mạng:** tải task/detail/work-package/geometry cần dùng. [operatorOfflineCache](../../src/api/operatorOfflineCache.ts) và [operatorLocalTasks](../../src/offline/operatorLocalTasks.ts) phân vùng theo actor/environment; fallback chỉ cho lỗi transport thích hợp, không che HTTP từ chối quyền. ETag từ cache bị loại khỏi quyền ghi offline.
2. **Đọc local:** danh sách/chi tiết đã tải giúp tiếp tục chuẩn bị; không đủ dữ liệu phải nêu thiếu. Không tạo offline accept/start hoặc dùng Crew enrollment/snapshot/API-130 cho Operator.
3. **Chọn video và lưu nháp:** [operatorUploadDraft](../../src/api/operatorUploadDraft.ts) lưu lựa chọn/thời gian; [droneLocalFiles](../../src/api/droneLocalFiles.ts) bảo toàn file/checksum/provenance và media binding actor/environment/role. Kiểm session sau các await trước publish kết quả vào draft.
4. **MediaVault/restart:** provider đã có phải seal và đọc chunk xác thực (range ≤1 MiB); lỗi provider không fallback về plaintext giữ lại. Provider vắng chỉ có legacy behavior, không được claim encrypted storage trên iOS/Expo Go. Tệp nguồn plaintext được giữ theo implementation; chưa có proof toàn bộ media cũ đã migration/xóa plaintext. Force-stop không được làm mất draft/file/journal.
5. **Có mạng/manual resume:** phục hồi phiên, kiểm lại current assignment/project/drone/version và quyền trên task, rồi tiếp tục upload. Complete chưa phải VERIFIED; [droneDatasetWorkflow](../../src/api/droneDatasetWorkflow.ts) chỉ nộp file được BE xác minh và đọc lại dataset.
6. **Timeout/retry:** [droneTaskJournal](../../src/api/droneTaskJournal.ts) giữ immutable body/key/precondition của intent cũ, xử lý UNKNOWN_OUTCOME bằng readback/reconcile. Không tạo dataset thứ hai chỉ vì mất response. Không đổi actor/environment hoặc dùng cached version để né conflict.

```mermaid
flowchart LR
  A["Tải task khi online"] --> B["Đọc cache đúng identity"]
  B --> C["Chọn video và thời gian; lưu draft/Vault"]
  C --> D["Force-stop rồi mở lại draft"]
  D --> E["Online: xác thực và kiểm quyền/version lại"]
  E --> F["Manual resume upload; chờ VERIFIED"]
  F --> G["Nộp dataset cùng intent; GET readback"]
```

### Evidence và giới hạn

Ca 25/11 dùng **MP4 synthetic 7.915 byte**, Pixel Android 14 và Docker b891e88: offline pick/save → force-stop → mở lại → online manual resume → server readback đúng một dataset, integrity PASSED. VERIFY_PENDING từng kéo dài quá cửa sổ quan sát; continue đọc lại cùng upload đã VERIFIED, không upload part lần nữa. [Android review](../worklogs/OFFLINE-OPERATOR-ANDROID-20261125-review.md), [Vault review](../worklogs/OFFLINE-OPERATOR-VAULT-20261125-review.md), [cold-read](../worklogs/OPERATOR-OFFLINE-COLD-READ-20261115.md).

Chỉ `ANDROID_E2E_VERIFIED`/`HTTP_VERIFIED` cho ca nhỏ đó; không chứng minh video DJI lớn, ngắt giữa part, mọi cold-start state hoặc background auto-sync. Terrain OperatorLocalTasks hiện có source/logic evidence nhưng chưa mở runtime offline trong đợt UI mới. Acceptance chi tiết và artifact local nằm tại [08](08-testing-and-acceptance.md).

## 7. FastTrack Late Claim

Crew mở **Khai báo muộn** từ chi tiết nhiệm vụ FastTrack. Nguồn tạo hồ sơ là bản ký START trong journal mà máy chủ từ chối vì đến sau hạn (`fast_track_offline_authority_not_activated`, `durableAcknowledgment=false`). App giữ nguyên bản ký và chỉ gắn FINISH tương ứng nếu nguồn phụ thuộc đó đã được lưu và máy chủ xác nhận. Hồ sơ có thể gửi khi thiếu FINISH hoặc chưa có ảnh. Ảnh AFTER được đính kèm khi upload đã `VERIFIED` và metadata khớp.

App lưu lệnh tạo/gửi trước POST. Lượt đối soát dùng lại nội dung, `Idempotency-Key` và `If-Match` theo phiên bản của chính hồ sơ. Khi xung đột phiên bản, Crew phải tải lại và xem nội dung trước khi gửi lệnh mới. PM có thể yêu cầu bổ sung, từ chối hoặc ghi nhận kết quả theo ngoại lệ. Sau quyết định cuối, Crew chỉ xem kết quả và lịch sử.

`ACCEPTED_RESULT_ONLY` là ghi nhận kết quả ngoại lệ. Ba cờ `originalTimeVerified`, `executionAuthorizationCreated` và `formalRepairResolved` đều là `false`. Trạng thái sửa chữa chính thức do quy trình sửa chữa quyết định.

## Cập nhật Offline và Sync 14/12/2026

Crew giữ durable journal, signed offline authority, snapshot/time anchor, Late Claim, recovery, handover và receipt/readback. Tối ưu mở nhiệm vụ chỉ tái sử dụng native probe, retain và offline preparation theo lifecycle, không bỏ kiểm actor/session/assignment/ETag.

Operator video ledger tách phần đã ACK khỏi phần còn thiếu. Resume chỉ gửi part thiếu, giữ ETag theo `partNumber`, serialize journal update và không Complete sau cancel hoặc khi thiếu part. Worker pool chỉ chạy trong điều kiện Dev Client/parallel-read đã nêu ở kiến trúc. Pause/resume và tự resume sau dừng vẫn có giới hạn evidence, root cause `NOT_VERIFIED`.

Reporter private cache là cache tạm theo session/actor. Binary write phải hoàn tất trước khi trả URI, abort/blur/đổi actor phải dọn file dở và không giữ cache trái policy. Ảnh gốc, quyền và API-210/218 không bị thay đổi.

`SOURCE_VERIFIED` và `LOGIC_TESTED` ở đây không thay cho `HTTP_VERIFIED` hoặc `ANDROID_E2E_VERIFIED`. Native production signed offline vẫn `NATIVE_ACCEPTANCE_VERIFIED=false`.
