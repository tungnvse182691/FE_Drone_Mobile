# 02. Kiến trúc FE Mobile

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED`

## 1. Cấu trúc thư mục thực tế

```text
FE_AppMobile/
├── app/                              # Expo Router (file-based routing)
│   ├── _layout.tsx                   # Root <Stack /> + QueryClientProvider + AuthGuard
│   ├── index.tsx                     # Entrypoint điều hướng theo trạng thái phiên/vai trò
│   ├── (auth)/                       # Đăng nhập, đăng ký Reporter, xác thực OTP, đổi mật khẩu bắt buộc
│   ├── (reporter)/                   # Màn hình cho vai trò REPORTER
│   ├── (drone)/                      # Màn hình cho vai trò DRONE_OPERATOR
│   └── (crew)/                       # Màn hình cho vai trò REPAIR_CREW
├── src/
│   ├── api/                          # API client, adapter vai trò, workflow/draft/journal theo domain
│   ├── components/                   # Component dùng chung và theo vai trò (crew/, ...)
│   ├── constants/                    # routes.ts, defect-types.ts
│   ├── offline/                      # SQLCipher DB, upload queue, signed sync, media vault access
│   ├── store/                        # Zustand stores (auth, offline, reporter, uploads, secureSession)
│   ├── types/                        # Kiểu dữ liệu & enum
│   ├── utils/                        # UUID, base64, formatting, presentation helpers
│   └── design-tokens.ts              # Nguồn duy nhất cho màu sắc, typography, spacing
├── modules/
│   └── roadguard-offline-crypto/     # Expo Native Module (Kotlin/Java/C++ JNI + TypeScript bridge)
├── plugins/
│   └── withRoadGuardAndroidSecurity.js  # Expo config plugin (allowBackup=false, extraction rules, fontScale, signing)
├── docs/
│   ├── specs/                        # Canonical specs (06_Mobile-Expo, 00_Governance, ...)
│   ├── worklogs/                     # Bằng chứng nghiệm thu và nhật ký kỹ thuật
│   └── knowledge-space/              # Bộ tài liệu Knowledge Space này
└── tests/                            # Unit, targeted, regression và native probe
```

---

## 2. Điều hướng Expo Router & AuthGuard

Thiết kế điều hướng tuân thủ các bất biến trong [app/_layout.tsx](../../app/_layout.tsx) và [src/constants/routes.ts](../../src/constants/routes.ts):
- **Root `<Stack />` luôn mount:** Tránh điều hướng bằng conditional `<Redirect />` thay thế Stack; mọi chuyển hướng theo phiên/vai trò/đổi mật khẩu bắt buộc được xử lý trong `useEffect` của `AuthGuard` qua hàm thuần `authGuardDestination()`.
- **Phân tách 4 nhóm route rõ ràng:**
  - `(auth)`: công khai cho bootstrap đăng nhập, đăng ký, OTP và `force-change-password` (khi có forced context hợp lệ).
  - `(reporter)`: một số màn khởi đầu cho khách (`home`, `report`, `account`, `capture`) mở được trước đăng nhập; các màn tra cứu/bổ sung yêu cầu phiên `REPORTER` đã xác thực.
  - `(drone)`: chỉ cho `DRONE_OPERATOR`.
  - `(crew)`: chỉ cho `REPAIR_CREW`.
- **Xử lý thay đổi cỡ chữ Android (`fontScale`):** Plugin [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) bổ sung cờ `fontScale` vào `android:configChanges` của `MainActivity` để ngăn Android hủy/tạo lại Activity gây chồng lặp Expo Router root (`RUNTIME_VERIFIED` trên emulator API 34 ngày `2026-11-30`).

---

## 3. Quản lý State (Zustand & TanStack Query)

- **Zustand (`src/store/`):**
  - [src/store/auth.ts](../../src/store/auth.ts) & [src/store/secureSession.ts](../../src/store/secureSession.ts): giữ trạng thái phiên (`authReady`, `user`, `token`, `status`, `forcedChangeUsername`), khôi phục refresh token từ `SecureStore` và đồng bộ với `AuthBridge` của API client. Không lưu access token/password trong SQLite.
  - [src/store/offline.ts](../../src/store/offline.ts), [src/store/uploads.ts](../../src/store/uploads.ts), [src/store/reporter.ts](../../src/store/reporter.ts): trạng thái hàng đợi cục bộ và phiên làm việc.
- **TanStack Query:** Quản lý server-state đọc dữ liệu và invalidate sau mutation có xác nhận từ BE.

---

## 4. API Client & Xác thực (`src/api/client.ts`, `src/api/authApi.ts`)

- **Hai instance Axios tách biệt** trong [src/api/client.ts](../../src/api/client.ts):
  - `bareClient`: dùng cho các route bootstrap/anonymous (`/auth/android/login`, `/auth/android/refresh`, đăng ký/OTP/đổi mật khẩu bắt buộc) nhằm tránh vòng lặp interceptor.
  - `apiClient`: dùng cho mọi request cần `Authorization: Bearer <accessToken>`, tự động gắn header và xử lý refresh token theo cơ chế **single-flight** (tránh nhiều request 401 gọi refresh đồng thời) rồi thay cặp token nguyên tử.
- **Ánh xạ vai trò (Role Adapter):** BE trả hai dạng mã vai trò khác nhau (`/auth/android/login` và `/me` trả dạng V2 như `OPERATOR`/`CREW`; `/profile` trả dạng DB-code như `DRONE_OPERATOR`/`REPAIR_CREW`). FE chuẩn hóa toàn bộ qua adapter vai trò trước khi lưu store.
- **Chuẩn hóa lỗi & Concurrency:**
  - Mọi lỗi HTTP `application/problem+json` được phân tích qua [src/api/problemDetails.ts](../../src/api/problemDetails.ts) và giữ nguyên status/code/correlationId.
  - Gửi `Idempotency-Key` và `If-Match` theo contract của từng operation. Khi cần `If-Match`, dùng strong ETag/rowversion của đúng tài nguyên. Xem [ma trận API và header](04-screen-api-mapping.md) để đối chiếu các điều kiện và xử lý HTTP `409`, `412`, `428`.
- **Cơ chế phân giải `API_BASE_URL`:**
  1. Ưu tiên `EXPO_PUBLIC_API_HOST` + `EXPO_PUBLIC_API_PORT` (mặc định cổng `18081`, Docker sandbox QA thường dùng `18181`).
  2. Nếu không cấu hình host: Android tự chọn `http://10.0.2.2:<port>/api/v1` (alias host trên emulator), Web/mặc định chọn `http://localhost:<port>/api/v1`.

---

## 5. Native Module & Cơ sở dữ liệu cục bộ

### 5.1. Local Database (SQLite + SQLCipher)
- Khởi tạo đồng bộ qua hàng rào `openProtectedDatabase()` trong [src/offline/encryptedDatabase.ts](../../src/offline/encryptedDatabase.ts) và [src/offline/database.ts](../../src/offline/database.ts).
- Sinh khóa 256-bit hex lưu trong `SecureStore` (`roadguard.database.protection.v1`, cờ `WHEN_UNLOCKED_THIS_DEVICE_ONLY`), di trú từ DB cũ sang `roadguard.encrypted.v1.db` bằng `sqlcipher_export('encrypted')`, đối chiếu toàn bộ schema và multiset từng dòng (`verifyCopy`) rồi kiểm tra `PRAGMA integrity_check` trước khi kích hoạt.
- Bản native build **fail closed** (`LOCAL_STORAGE_PROTECTION_UNAVAILABLE`) nếu thiếu SQLCipher; chế độ plaintext chỉ dành riêng cho sandbox Expo Go khi không có native SQLCipher.

### 5.2. Native Module `RoadguardOfflineCrypto`
Nằm tại [modules/roadguard-offline-crypto/](../../modules/roadguard-offline-crypto/index.ts), cung cấp 4 nhóm năng lực qua Expo Modules API:
1. **Ký số & bảo mật thiết bị (`RoadguardOfflineCryptoModule.kt`, `StrictP256.java`):** Quản lý `installationId`, sinh/kiểm tra cặp khóa P-256 trong `AndroidKeyStore`, ký manifest (`SHA256withECDSA` chuyển chuẩn IEEE P1363 64-byte), xác minh chữ ký.
2. **Local Media Vault (`LocalMediaVault.kt`, `LocalFileCrypto.java`, `publication.cpp`):** Mã hóa tệp media cục bộ bằng `AES-256-GCM` theo từng chunk 64 KiB, đọc theo dải byte (`readMediaRange` ≤ 1 MiB) và publish nguyên tử bằng JNI (`rename` no-replace + `fsync` thư mục).
3. **Đồng hồ đơn điệu (`monotonicClockSample`):** Đọc `SystemClock.elapsedRealtime()` và `Settings.Global.BOOT_COUNT` phục vụ Server Time Anchor.
4. **Đóng gói Handover (`HandoverPackage.java`, `HandoverPackageJson.java`, `HandoverPrimitives.java`):** Mã hóa/giải mã gói 42A (ECDH + HKDF-SHA256 + AES-GCM) — hiện Mobile đã ngừng export/import 42A từ 28/11/2026.

---

## 6. Ranh giới trách nhiệm FE Mobile và Backend

| Thành phần | Trách nhiệm của FE Mobile | Trách nhiệm của Backend (Authority) |
| :--- | :--- | :--- |
| **Phân quyền & phiên** | Gửi Bearer token, kiểm tra guard actor/session/environment trước & sau mọi `await`, chặn màn hình sai vai trò | Xác thực JWT, kiểm tra quyền theo dự án/vai trò/tài nguyên, thu hồi phiên |
| **Nghiệp vụ & trạng thái** | Thu thập dữ liệu hiện trường, hiển thị đúng readback từ server, không tự chế ID/trạng thái | Quyết định trạng thái nhiệm vụ, điều kiện `Fast Track`, phân công, duyệt/từ chối, đóng nghĩa vụ |
| **Media & Upload** | Chụp/chọn file, tính SHA-256, mã hóa vault cục bộ, upload các phần lên presigned URL, poll trạng thái | Cấp presigned URL, xác minh checksum & nội dung (`VERIFIED`), kiểm tra quyền sở hữu tệp |
| **Offline & Idempotency** | Ghi durable journal trước POST, giữ bất biến body/key/chữ ký, đối chiếu readback khi mất kết nối | Kiểm tra `Idempotency-Key`, `If-Match`, chữ ký P-256, snapshot lineage, chống replay và trả per-item receipt |

Phiên bản cài đặt theo [package-lock.json](../../package-lock.json). [package.json](../../package.json) khai báo React Native `0.88.1` và khoảng Dev Client `~58.0.20`. Lockfile tại baseline chốt lần lượt `0.88.1` và `58.0.21`.
