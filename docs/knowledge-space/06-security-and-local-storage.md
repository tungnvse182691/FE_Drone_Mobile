# 06. Bảo mật & Lưu trữ cục bộ (Security and Local Storage)

> Cập nhật: `2026-12-14` · Source theo [baseline](00-README.md#1-baseline-và-authority). `NATIVE_ACCEPTANCE_VERIFIED=false`; evidence theo thiết bị/build tại [08](08-testing-and-acceptance.md).

## 1. Các lớp bảo vệ dữ liệu trên thiết bị

| Lớp lưu trữ | Công nghệ & vị trí triển khai | Dữ liệu bảo vệ | Nguyên tắc bất biến |
| :--- | :--- | :--- | :--- |
| **Phiên & khóa DB** | `expo-secure-store` ([src/store/auth.ts](../../src/store/auth.ts), [src/offline/database.ts](../../src/offline/database.ts)) | Refresh token, khóa mã hóa SQLCipher (`roadguard.database.protection.v1`) | Dùng cờ `WHEN_UNLOCKED_THIS_DEVICE_ONLY`; không lưu password/access token/private key plaintext trong SQLite hoặc AsyncStorage |
| **Cơ sở dữ liệu cục bộ** | `expo-sqlite` + **SQLCipher** ([src/offline/encryptedDatabase.ts](../../src/offline/encryptedDatabase.ts)) | Drafts, durable journal, upload ledger, Time Anchor exchange | Tự động kiểm tra `PRAGMA cipher_version` và `PRAGMA integrity_check`; bản native build **fail closed** nếu thiếu SQLCipher |
| **Kho ảnh/video cục bộ** | **Local Media Vault** ([LocalMediaVault.kt](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalMediaVault.kt), [LocalFileCrypto.java](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalFileCrypto.java)) | Media đã được đưa vào kho bởi luồng tương ứng | Khóa AES-256 trong `AndroidKeyStore`, mã hóa AES-GCM theo chunk. AAD gồm header, ngữ cảnh binding và asset, cùng chỉ số chunk. Ghi tệp qua bước publish nguyên tử |
| **Khóa ký số thiết bị** | **AndroidKeyStore** ([RoadguardOfflineCryptoModule.kt](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/RoadguardOfflineCryptoModule.kt)) | Cặp khóa ECDSA P-256 (`sign`) và khóa thỏa thuận P-256 (`agree`) | Private key không bao giờ xuất ra ngoài; tạo khóa tường minh; mất khóa buộc đi luồng `KEY_LOSS_RECOVERY_REQUIRED`, không tự sinh lại âm thầm |
| **Cấu hình Android Manifest** | [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) | Toàn bộ dữ liệu app & release signing | Ép `allowBackup="false"`, `fullBackupContent="false"`, `dataExtractionRules` loại trừ mọi domain cloud-backup/device-transfer; chặn release build nếu thiếu keystore upload |

SQLCipher migration qua `sqlcipher_export`, kiểm schema/multiset bản ghi và integrity trước kích hoạt DB mã hóa; thiếu SQLCipher trên native thì fail closed. SecureStore bảo vệ secret khi lưu, không tự chứng minh private key EC có hardware custody. MediaVault chỉ bảo vệ media thực sự đi qua writer/reader tương ứng; Operator còn giữ nguồn plaintext, không claim đã xóa/migrate toàn bộ tệp cũ.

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

| Thành phần mật mã | Chuẩn wire / thuật toán | Mức API Android OS tối thiểu | Trạng thái source hiện hành |
| :--- | :--- | :---: | :--- |
| **Ký manifest Signed Sync** | ECDSA `secp256r1` (`PURPOSE_SIGN`, `SHA256withECDSA`, chữ ký IEEE P1363 64 byte) | **API 23** (Android 6.0) | Đang bị chặn cùng gate `SDK_INT >= 31` trong `RoadguardOfflineCryptoModule.kt` |
| **Local Media Vault** | AES-256-GCM (`AES/GCM/NoPadding`) trong `AndroidKeyStore` | **API 23** (Android 6.0) | Có nhánh API 28 dùng `KeyInfo.isInsideSecureHardware()`. Không dùng smoke SQLCipher/font để suy Vault key lifecycle đã PASS đầy đủ trên OPPO. |
| **Đọc mức bảo mật khóa** | `KeyInfo.getSecurityLevel()` / `KeyInfo.isInsideSecureHardware()` (fallback dưới API 31) | **API 31** / **API 23** | `level()` đã có fallback `HARDWARE_UNSPECIFIED` cho API < 31, nhưng `capability()` vẫn yêu cầu `SDK_INT >= 31` |
| **ECDH trong AndroidKeyStore (Handover 42A)** | `KeyProperties.PURPOSE_AGREE_KEY` + `KeyAgreement("ECDH")` | **API 31** (Android 12) | **Phụ thuộc thật vào API 31** của hệ điều hành Android |

> **Xác minh phía Backend (`SOURCE_VERIFIED`):** Backend (`OfflineCryptoFormat.cs`, `OfflineDeviceRegistration.cs`, `OfflinePackageAuthentication.cs`) chỉ kiểm tra 2 public key P-256 SPKI hợp lệ khác nhau và chữ ký IEEE P1363 chuẩn; **Backend không kiểm tra Android API level, không yêu cầu attestation và không phân biệt hardware-backed với software key**.

---

## 4. Cách ly Production và QA Sandbox

- **Production gate (`NATIVE_ACCEPTANCE_VERIFIED=false`):** Khai báo tại [bridge native](../../modules/roadguard-offline-crypto/index.ts). Ghi offline production bị chặn (`BLOCKED_NATIVE`) qua `requireOfflineNativeAcceptance()` đến khi đủ native proof; không mở bằng font fix, host probe hoặc QA screenshot.
- **Điều kiện QA của baseline:** Kotlin `qaEnabled()` kiểm `FLAG_DEBUGGABLE` và dấu hiệu emulator. `prefix()` yêu cầu sandbox HTTP loopback cổng 18181/path `/api/v1` rồi chọn namespace `roadguard.offline.qa.v1.*`. `capability()` và `createKeys()` vẫn có API ≥ 31 gate; TypeScript `offlineQaNativeFor()` có guard riêng. Ca signed QA Pixel API 34 không chứng minh nhánh này được phép trên OPPO API 28 hoặc endpoint Ubuntu.
- **Signing APK khác signing journal:** APK QA có thể dùng chứng thư Android Debug và vẫn là standalone release không debuggable. Điều này không chứng minh signer ECDSA/hardware production, không cấp thẩm quyền replay offline.
- **Quy tắc chống rò rỉ bí mật:** Không bao giờ đưa password, JWT, refresh token, private key, presigned URL, nội dung `.env` chứa bí mật, dữ liệu khách hàng hay serial thiết bị thật vào log, commit hoặc tài liệu chia sẻ.

Đối chiếu implementation trực tiếp tại [RoadguardOfflineCryptoModule.kt](../../modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/RoadguardOfflineCryptoModule.kt): QA guard, `level`, `capability` và `createKeys`. Nhánh đọc API 28 không loại bỏ gate tạo/khả dụng cặp khóa API 31.

## 5. Android 9: compatibility và giới hạn native

- Probe lịch sử `40c0de4` có `HOST_TEST_VERIFIED`: targeted 30/30 và 114/114, interop JVM/Node/.NET, TypeScript và Java. Không dùng thiết kế probe để mô tả gate source main hiện tại đã được mở.
- Probe dùng ECDSA với AndroidKeyStore và thiết kế ECDH bằng phần mềm, bảo vệ vật liệu khóa khi lưu bằng AES-GCM. Kết quả host không chứng minh phần cứng giữ khóa ECDH hoặc ký thực tế trên OPPO.
- Các fix **3e48edb / 07dbf8f / 45f457f** giữ preload/native MaterialIcons, font face Roboto/Sansation và responsive Android. **59aa464** giữ native SHA256. Typeface/font compatibility là trục UI, không phải proof native signed offline.
- Evidence OPPO 03/12 đã có: standalone ARM64 pre-Terrain cold start, font/icon, login ba role, session restart, offline reopen/local draft SQLCipher + SecureStore và reconnect; không còn đúng khi ghi “chưa cài ARM64/chưa kiểm SQLCipher”. [Worklog OPPO](../worklogs/UBUNTU-APK-RELEASE-OPPO-ACCEPTANCE-20261203.md)
- Cùng ca đó, API 28 hiển thị fail-closed gửi ngoại tuyến đúng kỳ vọng. Signed FIELD/NORMAL production trên OPPO, custody/hardware key, toàn bộ Vault lifecycle và BOOT_COUNT API 28 chưa đủ acceptance. UI Terrain mới cũng chưa được physical acceptance. `NATIVE_ACCEPTANCE_VERIFIED=false` giữ nguyên.

## 6. Ranh giới recovery và dữ liệu nhạy cảm

Pending journal/media/draft giữ nguyên khi logout; identity bất biến của record cũ và current authority lúc resume phải đồng thời hợp lệ. Mất khóa không tự tạo khóa mới để giải mã/ký lại dữ liệu cũ. Không reset DB, clear data, uninstall hoặc xóa vault để “sửa” recovery nếu chưa có quyết định bảo toàn dữ liệu.

Không log/commit token, password, OTP, private key, signed URL, PII hoặc serial thiết bị thật. Screenshot chỉ giữ trạng thái cần nghiệm thu; OTP/email fixture nhạy cảm phải được loại khỏi ảnh chia sẻ. Recovery đăng ký giữ context trong RAM không đồng nghĩa secret được persist để hỗ trợ process death. [Offline](05-offline-and-sync.md), [Auth](03-business-workflows.md#11-otp-thoát-màn-và-phục-hồi-đăng-ký).

## Cập nhật bảo mật và lưu trữ 14/12/2026

- Reporter binary cache giữ authorization, refresh/session/actor guard, MIME/size limit, AbortSignal và cleanup riêng tư. Không đưa Bearer, cookie, CSRF hoặc signed URL vào storage PUT ngoài contract. Không trả URI trước khi ghi và kiểm kích thước hoàn tất.
- Operator upload giữ SHA-256/source recheck, signed URL/headers, idempotency/authority, ETag/journal, retry/resume và VERIFIED. Concurrency là tối ưu có cờ trong Dev Client, không phải bỏ guard hay đổi quyền.
- Crew offline tiếp tục phân tách immutable command identity với current authority, kiểm lại sau await/restart và giữ pending journal/media khi logout.
- API 28 compatibility và native crypto hiện có không mở native production gate. Android mode 3, hardware signer và signed offline production acceptance còn thiếu evidence.

Không ghi token, mật khẩu, OTP, private key, signed URL, PII hoặc serial thiết bị vào Knowledge Space.
