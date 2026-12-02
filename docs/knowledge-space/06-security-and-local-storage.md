# 06. Bảo mật & Lưu trữ cục bộ (Security and Local Storage)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED` · `NATIVE_ACCEPTANCE_VERIFIED = false`

## 1. Các lớp bảo vệ dữ liệu trên thiết bị

| Lớp lưu trữ | Công nghệ & vị trí triển khai | Dữ liệu bảo vệ | Nguyên tắc bất biến |
| :--- | :--- | :--- | :--- |
| **Phiên & khóa DB** | `expo-secure-store` ([src/store/auth.ts](../../src/store/auth.ts), [src/offline/database.ts](../../src/offline/database.ts)) | Refresh token, khóa mã hóa SQLCipher (`roadguard.database.protection.v1`) | Dùng cờ `WHEN_UNLOCKED_THIS_DEVICE_ONLY`; không lưu password/access token/private key plaintext trong SQLite hoặc AsyncStorage |
| **Cơ sở dữ liệu cục bộ** | `expo-sqlite` + **SQLCipher** ([src/offline/encryptedDatabase.ts](../../src/offline/encryptedDatabase.ts)) | Drafts, durable journal, upload ledger, Time Anchor exchange | Tự động kiểm tra `PRAGMA cipher_version` và `PRAGMA integrity_check`; bản native build **fail closed** nếu thiếu SQLCipher |
| **Kho ảnh/video cục bộ** | **Local Media Vault** ([LocalMediaVault.kt](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalMediaVault.kt), [LocalFileCrypto.java](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalFileCrypto.java)) | Media đã được đưa vào kho bởi luồng tương ứng | Khóa AES-256 trong `AndroidKeyStore`, mã hóa AES-GCM theo chunk. AAD gồm header, ngữ cảnh binding và asset, cùng chỉ số chunk. Ghi tệp qua bước publish nguyên tử |
| **Khóa ký số thiết bị** | **AndroidKeyStore** ([RoadguardOfflineCryptoModule.kt](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/RoadguardOfflineCryptoModule.kt)) | Cặp khóa ECDSA P-256 (`sign`) và khóa thỏa thuận P-256 (`agree`) | Private key không bao giờ xuất ra ngoài; tạo khóa tường minh; mất khóa buộc đi luồng `KEY_LOSS_RECOVERY_REQUIRED`, không tự sinh lại âm thầm |
| **Cấu hình Android Manifest** | [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) | Toàn bộ dữ liệu app & release signing | Ép `allowBackup="false"`, `fullBackupContent="false"`, `dataExtractionRules` loại trừ mọi domain cloud-backup/device-transfer; chặn release build nếu thiếu keystore upload |

---

## 2. Cơ chế ràng buộc (Binding) và Vòng đời khóa

- **Actor / Environment / Device binding:**
  - Khóa ký số gắn chặt theo chuỗi JSON 4 phần tử `[actorId, environmentUrl, "REPAIR_CREW", deviceId]` rồi băm SHA-256 làm hậu tố alias trong `AndroidKeyStore` (`roadguard.offline.v1.<sha256>.sign` và `.agree`).
  - Khóa Local Media Vault tách biệt hoàn toàn theo 3 phần tử `[actorId, environmentUrl, role]` (`roadguard.media.v1.<sha256>`).
  - Binding xác định namespace khóa theo actor và môi trường. Kiểm chứng khôi phục và cách ly trên thiết bị phải dựa vào evidence của từng ca.
- **Chống sinh lại khóa âm thầm (Key Loss Recovery):**
  - Trước khi sinh khóa trong `AndroidKeyStore`, native module ghi cờ đánh dấu vào `SharedPreferences` (`roadguard.offline.key-lifecycle` / `roadguard.media.key-lifecycle`).
  - Nếu khóa biến mất khỏi Keystore trong khi cờ lifecycle đã bật (hoặc chỉ còn 1 trong 2 khóa `sign`/`agree`), module từ chối chạy và ném `KEY_LOSS_RECOVERY_REQUIRED` / `MEDIA_KEY_RECOVERY_REQUIRED` để bảo toàn bằng chứng chưa đồng bộ và buộc phục hồi có kiểm soát.

---

## 3. Thuật toán mật mã & Đối chiếu tương thích Android API (API 28 vs API 31)

| Thành phần mật mã | Chuẩn wire / thuật toán | Mức API Android OS tối thiểu | Trạng thái trên FE xuất bản (`64e2c92`) |
| :--- | :--- | :---: | :--- |
| **Ký manifest Signed Sync** | ECDSA `secp256r1` (`PURPOSE_SIGN`, `SHA256withECDSA`, chữ ký IEEE P1363 64 byte) | **API 23** (Android 6.0) | Đang bị chặn cùng gate `SDK_INT >= 31` trong `RoadguardOfflineCryptoModule.kt` |
| **Local Media Vault** | AES-256-GCM (`AES/GCM/NoPadding`) trong `AndroidKeyStore` | **API 23** (Android 6.0) | Có nhánh xử lý API 28 trong source, dùng `KeyInfo.isInsideSecureHardware()`. Runtime OPPO `NOT_RUN`. |
| **Đọc mức bảo mật khóa** | `KeyInfo.getSecurityLevel()` / `KeyInfo.isInsideSecureHardware()` (fallback dưới API 31) | **API 31** / **API 23** | `level()` đã có fallback `HARDWARE_UNSPECIFIED` cho API < 31, nhưng `capability()` vẫn yêu cầu `SDK_INT >= 31` |
| **ECDH trong AndroidKeyStore (Handover 42A)** | `KeyProperties.PURPOSE_AGREE_KEY` + `KeyAgreement("ECDH")` | **API 31** (Android 12) | **Phụ thuộc thật vào API 31** của hệ điều hành Android |

> **Xác minh phía Backend (`SOURCE_VERIFIED`):** Backend (`OfflineCryptoFormat.cs`, `OfflineDeviceRegistration.cs`, `OfflinePackageAuthentication.cs`) chỉ kiểm tra 2 public key P-256 SPKI hợp lệ khác nhau và chữ ký IEEE P1363 chuẩn; **Backend không kiểm tra Android API level, không yêu cầu attestation và không phân biệt hardware-backed với software key**.

---

## 4. Cách ly Production và QA Sandbox

- **Production gate (`NATIVE_ACCEPTANCE_VERIFIED = false`):** Khai báo tại [modules/roadguard-offline-crypto/index.ts](../../modules/roadguard-offline-crypto/index.ts#L61). Mọi thao tác ghi offline production bị chặn (`BLOCKED_NATIVE`) qua `requireOfflineNativeAcceptance()` cho đến khi có đầy đủ bằng chứng tương tác thiết bị thật + .NET interop + restart/custody.
- **Điều kiện QA của baseline:** Kotlin `qaEnabled()` kiểm cờ `FLAG_DEBUGGABLE` và dấu hiệu emulator trong fingerprint/model. `prefix()` kiểm URL sandbox loopback cổng `18181`, path `/api/v1`, rồi chọn namespace `roadguard.offline.qa.v1.*`. `capability()` và `createKeys()` áp điều kiện API 31. TypeScript `offlineQaNativeFor()` có guard riêng cho việc chọn nhánh QA. Tương thích QA trên thiết bị thật API 28 vẫn `IN_PROGRESS` ở checkpoint local.
- **Quy tắc chống rò rỉ bí mật:** Không bao giờ đưa password, JWT, refresh token, private key, presigned URL, nội dung `.env` chứa bí mật, dữ liệu khách hàng hay serial thiết bị thật vào log, commit hoặc tài liệu chia sẻ.

Đối chiếu mức API tại [Android Developers — KeyInfo](https://developer.android.com/reference/android/security/keystore/KeyInfo).

## 5. Checkpoint probe Android 9

- `HOST_TEST_VERIFIED` tại commit local `40c0de4` gồm targeted 30/30 và 114/114, interop JVM/Node/.NET, kiểm TypeScript và biên dịch Java. Đây là checkpoint probe local, chưa được xuất bản cùng Knowledge Space.
- Probe dùng ECDSA với AndroidKeyStore và thiết kế ECDH bằng phần mềm, bảo vệ vật liệu khóa khi lưu bằng AES-GCM. Kết quả host không chứng minh phần cứng giữ khóa ECDH hoặc ký thực tế trên OPPO.
- APK probe, kiểm thiết bị OPPO, SQLCipher, BOOT_COUNT, Media Vault và signed FIELD/NORMAL trên API 28 vẫn `NOT_RUN` tại checkpoint này. Việc mở signed QA trên API 28 còn phụ thuộc bằng chứng cách ly QA. Giữ `NATIVE_ACCEPTANCE_VERIFIED = false`.
