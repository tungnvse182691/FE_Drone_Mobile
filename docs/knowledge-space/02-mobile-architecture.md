# 02. Kiến trúc FE Mobile

> Cập nhật: `2026-12-14` · Implementation theo [baseline](00-README.md#1-baseline-và-authority); runtime acceptance được tách tại [08](08-testing-and-acceptance.md).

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
- **Xử lý thay đổi cỡ chữ Android (`fontScale`):** Plugin [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) bổ sung cờ `fontScale` vào `android:configChanges` của `MainActivity`. Checkpoint 30/11 đã kiểm việc đổi cỡ chữ trên emulator API 34; không khóa scaling. Cảnh báo development linking sau density recreation ở lượt Terrain vẫn có nguyên nhân chưa xác minh, xem [09](09-current-status.md).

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
  1. Ưu tiên **`EXPO_PUBLIC_API_BASE_URL` đầy đủ** nếu có: trim, bỏ dấu `/` cuối, chỉ nhận HTTP(S), không credential/query/fragment; URL sai bị từ chối.
  2. Sau đó `EXPO_PUBLIC_API_HOST` + `EXPO_PUBLIC_API_PORT` (mặc định `18081`, sandbox QA dùng `18181`).
  3. Không có host: Android dùng `http://10.0.2.2:<port>/api/v1`; iOS simulator/Web dùng localhost. Thiết bị thật cần cấu hình kết nối phù hợp. Không tự chuyển môi trường; URL còn là thành phần identity của dữ liệu offline.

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

## 7. Design System và Adaptive UI

### 7.1. Hướng thiết kế và quyết định owner

**Cinematic Terrain + Warm Minimalism**: header nâu tối có contour địa hình, hero theo vai trò ở trang chủ, nội dung tác nghiệp trên nền sáng ấm, card gọn và CTA cam rõ. Owner đã duyệt hướng này cho Reporter, Crew và Operator; các màn sâu đồng bộ cùng hệ thống thay vì lặp ảnh hero ở mọi màn. Màu/token hiện hành là authority implementation, ảnh demo không cấp phép thay logic hoặc ép giống từng pixel.

Logo chính thức [logo_hoanghai_icon.png](../../assets/logo_hoanghai_icon.png) có nền trong suốt; phần xe màu navy là nội dung logo. Quy chuẩn thiết kế cho phép nền kem nhỏ phía sau logo theo thiết kế đã duyệt để chi tiết navy không chìm vào header. Dùng `resizeMode="contain"`, giữ tỷ lệ và màu gốc; không tint, che chi tiết hoặc tự thay nhận diện. Tên doanh nghiệp là **Bê tông Hoàng Hải**.

Implementation tại `e211b9b`: nhánh Crew và các variant Operator compact/hero trong [AppHeader](../../src/components/AppHeader.tsx), cùng [ReporterHeader](../../src/components/ReporterHeader.tsx), có nền `warmColors.shell` phía sau logo. Reporter dùng cùng quy chuẩn 44dp, padding 3dp, `radius.lg`; viewport <380dp dùng `crewCompact.logo` 40dp qua helper adaptive hiện có. Ảnh chính thức giữ màu/tỷ lệ, không tint. Shared header áp dụng cho Home và các màn Reporter có logo; không đổi hero hoặc nghiệp vụ.

Auth giữ Warm Minimalism; riêng **Cinematic Login đã commit tại `930097f`** với ảnh tĩnh, scrim, native input và motion riêng trong `src/components/login/`. Giữ concept owner đã duyệt, logo đầy đủ 112dp/contain, chiều cao khối brand theo chiều cao màn hình có giới hạn, form có vùng thông báo lỗi và ScrollView/keyboard handling để tiếp cận CTA trên màn nhỏ. Recovery modal vẫn nền sáng ấm. API, guards, countdown/recovery và điều hướng theo role không đổi. Preview Metro không thay xác minh GitHub/APK. Master Spec ngoài repo được diễn giải theo source hiện hành.

### 7.2. Palette và semantic tokens

Nguồn duy nhất: [src/design-tokens.ts](../../src/design-tokens.ts). Không sao chép bảng màu riêng vào mỗi màn. Alias `colors`/`typography` cũ vẫn tồn tại cho caller chưa opt-in; không đổi global alias để vô tình đổi các role khác.

| Nhóm token | Giá trị | Cách dùng |
| --- | --- | --- |
| `warmColors.background`, `surface`, `surfaceWarm` | `#FEFAF7`, `#FFFFFF`, `#FEFDFC` | Nền màn, surface trắng, card ấm |
| `shell`, `surfaceHover` | `#FEF5EF`, `#FFF3E9` | Nền shell và phản hồi nhấn nhẹ |
| `accent`, `primary`, `primaryDark` | `#F47C20`, `#C44D0A`, `#A83E08` | Điểm nhấn; CTA chính; trạng thái nhấn CTA |
| `accentText` / `brandGold` / `focus` | `#A94109` | Chữ nhấn, link/focus có độ tương phản trên nền sáng |
| `accentSoft`, `accentSubtle`, `accentBorder` | `#FEE9D5`, `#FFF2E7`, `#E9A77E` | Nền/border nhấn; không tô mọi surface thành cam |
| `onSurface` / `neutral`, `secondary`, `muted` | `#241D19`, `#645B55`, `#756A62` | Chữ chính, chữ phụ và thông tin bổ trợ |
| `border`, `divider` | `#EADFD7`, `#F0E7E0` | Viền card/input và đường chia |
| `disabledBg`, `disabledText`, `overlay` | `#F3EEEA`, `#776D65`, `rgba(36,29,25,0.36)` | Disabled và nền modal; disabled phải có lý do nghiệp vụ |
| `reporterTerrain.header`, `onHeader`, `onHeaderMuted` | `#35241C`, `#FFF9F3`, `#EAD8CA` | Header Terrain dùng lại giữa các role |
| `success`, `warning`, `error`, `info` (kế thừa) | `#2F9E44`, `#F59E0B`, `#E5484D`, `#3B82F6` | Trạng thái có text/icon đi kèm; không chỉ phân biệt bằng màu |

Camera/map/video là ngoại lệ có chủ đích: camera dùng nền tối và overlay trạng thái trắng dễ đọc; map ưu tiên vùng quan sát và control rõ; video giữ nền/control phù hợp media. Hai ô video Operator dùng surface trung tính theo owner, không tô cam toàn khối. Ngoại lệ không thay palette nghiệp vụ hoặc bộ icon.

### 7.3. Typography, spacing, radius và icon

Roboto **400/500/700** tương ứng `Roboto`, `Roboto-Medium`, `Roboto-Bold`. Dùng font face đã preload/nhúng thay vì ép weight làm Android 9 rơi về font hệ thống. Sansation legacy vẫn có cho caller cũ; không thay Roboto Warm một cách tùy ý.

| `warmTypography` | Font | Cỡ chữ / lineHeight |
| --- | --- | --- |
| `headlineLg` | Roboto-Bold | 24 / 32 |
| `titleLg` | Roboto-Bold | 20 / 28 |
| `titleMd` | Roboto-Medium | 16 / 24 |
| `bodyLg` | Roboto | 16 / 24 |
| `bodyMd` | Roboto | 14 / 20 |
| `labelLg` | Roboto-Medium | 14 / 20 |
| `labelSm` | Roboto-Medium | 12 / 18 |
| `caption` | Roboto | 12 / 18 |

Font size theo đơn vị text React Native và tiếp tục chịu system fontScale; lineHeight trong style là giá trị nền, không phải cách khóa accessibility. Không dùng fixed-height text container gây cắt dấu tiếng Việt khi cỡ chữ tăng.

`spacing`: xs **4**, sm **8**, md **16**, lg **24**, xl **32**; `screenMargin` và `cardPadding` **16**. `radius`: sm **4**, md **8**, lg **12**, xl **20**, full **9999**. Card cơ sở radius12/padding16; Reporter card opt-in radius20, border token và shadow nhẹ/không elevation. Chọn variant theo nhóm đã duyệt, tránh tự tạo nhiều thang spacing.

Chỉ dùng **Google MaterialIcons** từ thư viện hiện hành; giữ preload `MaterialIcons.font` tại root và native font asset. Không cài bộ icon mới. Kích thước icon nhỏ hơn không đồng nghĩa vùng chạm nhỏ hơn: control tương tác tối thiểu **48dp**. Bảo toàn các fix `3e48edb`, `07dbf8f`, `45f457f` và native SHA256 `59aa464`; font/icon compatibility không thay production security gate.

### 7.4. Shared components và appearance thực tế

| Thành phần | Cơ chế implementation | Quy tắc tiếp tục phát triển |
| --- | --- | --- |
| [AppHeader](../../src/components/AppHeader.tsx) | Crew theo role; `crewHero`, `operatorCompact`, `operatorHero`; contour/brand/action slots | Header trang chủ gắn hero; màn sâu compact, back/avatar/icon không đè tên thương hiệu. Tính ngân sách chữ theo viewport/fontScale. |
| [ReporterHeader](../../src/components/ReporterHeader.tsx) | Header riêng Reporter, dùng token Terrain | Giữ nhận diện chung; hero chỉ ở ngữ cảnh được duyệt. |
| [SafeAreaScreen](../../src/components/SafeAreaScreen.tsx) | `default`, `warm`, `reporter`, `crew`, `operator`; scroll và keyboard-aware | Nền/screen inset opt-in. Android `ProviderInsetScreens` dùng nearest provider, không tạo provider mới hoặc cộng native inset lần hai. |
| [Button](../../src/components/Button.tsx), [InputField](../../src/components/InputField.tsx) | `appearance="warm"` hoặc default, minHeight48 | Chiều cao tăng theo nội dung; giữ validation, loading, disabled, handler và accessibility. |
| [Card](../../src/components/Card.tsx) | Card cơ sở nhận `style`; không có prop appearance | Dùng style/token role như [reporterCard](../../src/components/reporter/appearance.ts), không mô tả một API component chưa tồn tại. |
| [BottomNav](../../src/components/BottomNav.tsx) | `default`, `reporter`, `crew`; active route theo danh sách route chính xác | Operator tái dùng appearance Crew ở layout; icon22 mặc định, compact20; label cho phép co hợp lý, tab minHeight48. |

BottomNav có minHeight64 và padding dọc8 trong source, không phải chiều cao tuyệt đối khóa mọi fontScale. Bottom system inset thuộc route layout/dock; SafeAreaScreen chỉ xử lý top/left/right. Kiểm ownership trước khi thêm padding để không tạo hai lớp system navigation. Screen cần ẩn dock theo cấu trúc route hiện hành vẫn giữ chủ đích đó.

### 7.5. Adaptive Responsive Layout

Mục tiêu là **giữ bố cục, tỷ lệ thị giác và mật độ tương đồng** với Pixel đã duyệt, đồng thời tôn trọng viewport và cỡ chữ thật. Không hardcode model OPPO, không nhân toàn app bằng một hệ số, không khóa fontScale hay yêu cầu người dùng đổi cỡ chữ.

[crewAdaptiveLayout](../../src/components/crew/crewAdaptiveLayout.ts) dùng `useWindowDimensions` ở caller và ngân sách chiều rộng chữ theo fontScale. `crewCompact` kích hoạt khi width **<380dp**: inset12, logo40, headerIcon22, navIcon20, body13/20, header13/18, nav11/16, headline24/32, metric24/30. Đây là token visual theo không gian; vùng chạm vẫn ≥48dp. Header có thể xếp brand khi text budget thiếu, không làm chữ bị cắt.

- Ưu tiên hai cột KPI/card và dock; chỉ xuống hàng khi chiều rộng thực sau padding/icon và text scaling không đủ. Ví dụ Home Crew giữ hai KPI ở 360/font1.15 và 360/font1.3 trong evidence, 320/font1.3 cho phép xếp hàng dọc.
- Dùng flex, `minWidth:0`, `flexShrink` có chọn lọc, wrap và scroll cho nội dung dài. Không ép mọi card cùng chiều cao nếu phải cắt ngày tháng, đơn vị hoặc lỗi validation.
- Visual header/hero/logo/card có compact variant vừa đủ; CTA/input cần vùng chạm và chiều cao co giãn. Giữ keyboard handling theo màn, scroll được đến input/CTA trên màn thấp.
- Chuẩn đối chiếu chính: **Pixel 411dp/fontScale1.0**; cấu hình mô phỏng hẹp **360dp/fontScale1.15** theo OPPO A31 720×1600/density320/API 28. Phủ thêm **320, 390, 430dp**, fontScale **1.3** và màn lớn khi thích hợp. Không suy rằng mọi màn đã được kiểm tra với mọi tổ hợp cấu hình màn hình và cỡ chữ.
- Khi nghiệm thu: so cùng role/màn/trạng thái, kiểm header/hero/card/KPI/button/input/modal/form dài/dock, safe area và keyboard; hoàn nguyên density/fontScale emulator sau test.

### 7.6. Motion và ranh giới nghiệm thu

Ưu tiên ảnh tĩnh tốt kết hợp fade/translate/scale nhỏ và press feedback; không dùng video nền/3D hoặc animation nặng cho tác nghiệp. Dùng library đã có, hỗ trợ **Reduced Motion**, cleanup listener và dừng phù hợp khi background/unmount. Source đã commit có [CrewMotion](../../src/components/crew/CrewMotion.tsx) và [LoginMotion](../../src/components/login/LoginMotion.tsx) tại `930097f`. Login dùng native-driver opacity/transform, không ambient loop; chờ preference với fallback tĩnh, dừng/settle khi bàn phím, background hoặc blur, trở lại foreground không phát lại entrance. Unit tests kiểm cleanup và preference race; emulator chỉ nghiệm thu layout/lifecycle, không phải benchmark hiệu năng hay Android 9 physical acceptance.

**Design guideline** ở mục này hướng dẫn tiếp tục phát triển; **implementation** là source tại baseline; **runtime acceptance** chỉ gồm màn/trạng thái/cấu hình có worklog ở [08](08-testing-and-acceptance.md). Responsive trên Pixel API 34 không chứng minh Android 9 physical hoặc iPhone PASS. Không mở native production gate bằng một kết quả UI.

## Cập nhật kiến trúc 14/12/2026

- `app/(crew)/tasks.tsx` và `src/api/crewApi.ts` chia boundary inbox/detail theo identity, actor, assignment, session và strong ETag. API-080 được tái sử dụng cho detail/overview; focus refetch và retain không tạo request trùng khi request hiện hành còn dùng được.
- `src/api/droneDatasetWorkflow.ts` dùng worker pool có giới hạn cho `SURVEY_VIDEO` khi Dev Client hỗ trợ parallel reads. `EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS` chỉ được đọc trong `__DEV__`; giá trị `3` chọn tối đa ba worker, `1` chọn tuần tự, giá trị khác mặc định hai worker. Khi không phải Dev Client hoặc không có parallel-read capability, concurrency là một. Journal update được serialize và ETag gắn theo `partNumber`.
- `src/api/reporterApi.ts` dùng `expo/fetch` và đọc response theo chunk để ghi cache private. API-210 và API-218 vẫn qua auth/refresh/session/actor guard, MIME và size guard, AbortSignal và cleanup. URI chỉ trả sau khi file ghi xong và kích thước hợp lệ.
- Reporter Photo Viewer tái sử dụng URI cache đã có, dùng gesture dependency hiện hành cho pinch/double-tap/pan và không phát sinh request tải lại khi mở viewer. BottomNav Reporter chỉ đổi nhãn/căn tab, không đổi route hoặc navigation logic.
- Native production gate vẫn `NATIVE_ACCEPTANCE_VERIFIED=false`; source/host test không mở gate Android hardware hoặc signed offline production.
