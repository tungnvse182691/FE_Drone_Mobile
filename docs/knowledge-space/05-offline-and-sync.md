# 05. Cơ chế Offline & Đồng bộ (Offline and Sync)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED` (một số luồng đã `RUNTIME_VERIFIED` trên emulator API 34; `NATIVE_ACCEPTANCE_VERIFIED = false`)

## 1. Kiến trúc phân tầng dữ liệu cục bộ

RoadGuard tách rạch ròi giữa **nháp cục bộ (local draft)**, **ý định lệnh (journal intent)**, **byte lệnh bất biến (immutable wire command)**, **hàng đợi upload** và **biên nhận máy chủ (durable receipt)**:
- **Local draft:** Lưu số đo, mô tả và tham chiếu media theo workflow. SQLCipher bảo vệ bản ghi cục bộ. Local Media Vault bảo vệ tệp media đã được đưa vào kho. Thay đổi nháp không tự gửi request.
- **Offline session & Cross-session recovery:** Mỗi bản ghi journal gắn cố định `QueueIdentity` (`actor`, `role`, `environment`, `scope`, `partition`). Khi đăng xuất hoặc tắt đột ngột app (`force-stop`), **hàng đợi pending không bị xóa**. Sau khi đăng nhập lại, recovery chỉ được phép tiếp tục khi khớp đúng actor/role/environment/partition, kiểm xác nhận phiên, đăng ký và thẩm quyền theo workflow Crew đang tiếp tục ([src/api/crewOfflineDevice.ts](../../src/api/crewOfflineDevice.ts)).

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
   - Nếu máy đã khởi động lại (boot count tăng) mà chưa làm mới anchor, app fallback an toàn về schema 1 (`METADATA_MISSING`, `originalTimeVerified=false`) thay vì bịa thời gian. Trạng thái checkpoint: `TIME_ANCHOR_ANDROID_PASS` (`RUNTIME_VERIFIED` trên emulator API 34 ngày `2026-11-30`).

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

---

## 4. Upload Recovery & NORMAL Offline Closeout

- **Upload Admission & Resume ([src/api/crewOfflineAdmission.ts](../../src/api/crewOfflineAdmission.ts)):** Khi một item trong batch trả `PENDING_DEPENDENCY` (`evidence_upload_required` / `evidence_verification_pending`), app tự tiếp tục tải ảnh từ Local Media Vault qua phiên upload có gắn `captureOriginId` và checksum thật, sau đó gửi lại đúng byte batch ban đầu để BE hoàn tất admission.
- **NORMAL Offline Closeout:** Ca QA trong worklog ký assessment/start/finish ngoại tuyến, đồng bộ, tải ảnh `AFTER` và nộp hồ sơ sau sửa. Luồng đã được xác minh trên fixture đó: Crew sync → PM duyệt (`ACCEPT`, `Reviewed`) → Supervisor xác nhận cuối (`Confirmed`) → Mobile hiển thị lần lượt `Đã gửi hồ sơ` → `Hồ sơ đã được chấp nhận` → `Đã nghiệm thu` (`NORMAL_OFFLINE_CLOSEOUT_PASS`, `RUNTIME_VERIFIED` trên emulator API 34 ngày `2026-11-30`).

---

## 5. Giới hạn Handover 42A (`OUT_OF_SCOPE`)

- Theo ma trận Crew ([01_Crew-Screen-API-Matrix.md](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md)), **Mobile đã ngừng luồng export/import Handover 42A từ ngày 28/11/2026**.
- Handover 42A **không thuộc phạm vi nghiệm thu hiện tại** và không được tuyên bố hoàn tất. Các reader đọc bằng chứng 42A lịch sử (`grants`, `packages`, `artifacts`) chỉ tồn tại để tương thích dữ liệu cũ khi có grant và phạm vi thiết bị gốc.

Phạm vi kết quả được ghi trong [worklog NORMAL và Time Anchor](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md). Nghiệm thu riêng của FIELD, Fast Track và OPPO phải dùng evidence tương ứng.
