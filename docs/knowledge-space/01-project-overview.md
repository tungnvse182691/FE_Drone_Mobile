# 01. Tổng quan dự án RoadGuard Mobile

> Cập nhật: `2026-12-14` · `SOURCE_VERIFIED` theo [baseline và authority](00-README.md#1-baseline-và-authority). Kết quả thực thi nằm tại [08](08-testing-and-acceptance.md).

## 1. Mục tiêu của hệ thống RoadGuard

**RoadGuard** là hệ thống quản lý khảo sát, phát hiện, sửa chữa và nghiệm thu bảo hành mặt đường **bê tông xi măng (BTXM)** theo tiêu chuẩn **TCVN 10380:2014** cho **Công ty TNHH Xây dựng Bê tông Hoàng Hải**.

Chu trình khép kín của hệ thống gồm:
1. **Tiếp nhận hiện trạng:** Người dân/đại diện chủ đầu tư gửi phản ánh có ảnh chứng cứ (`REPORTER`), hoặc đội bay thực hiện khảo sát tuyến bằng drone RGB 4K + DSM/OpenDroneMap (`DRONE_OPERATOR`).
2. **Phân tích & quyết định:** Dịch vụ AI phân tích ảnh/video khảo sát để đề xuất ứng viên hư hỏng; **Project Manager (PM)** trên Web là người thẩm định và quyết định hư hỏng thật, lập kế hoạch hoặc kích hoạt sửa chữa nhanh.
3. **Thi công hiện trường:** Đội sửa chữa (**Repair Crew**) nhận nhiệm vụ trên Mobile, đo đạc hiện trường (`FIELD`), chụp ảnh `BEFORE`/`AFTER`, thực hiện sửa chữa (`NORMAL` hoặc `Fast Track`) với chế độ ngoại tuyến khi đáp ứng điều kiện ký và đồng bộ.
4. **Đánh giá & nghiệm thu:** PM xem xét hồ sơ sau thi công. Với NORMAL, Supervisor xác nhận nghiệm thu cuối. Với Fast Track, PM trực tiếp đánh giá và đóng lỗi theo luồng tương ứng.

---

## 2. Phạm vi của FE Mobile (`com.hoanghai.roadguard`)

FE Mobile chỉ phục vụ **3 vai trò tác nghiệp hiện trường**; 2 vai trò quản trị nằm hoàn toàn trên FE Web (`OUT_OF_SCOPE` trên Mobile):

| Vai trò | Mã vai trò cục bộ | Kênh sử dụng | Trách nhiệm chính |
| :--- | :--- | :--- | :--- |
| **Người phản ánh** | `REPORTER` | **Mobile Expo** (`/(reporter)`) | Đăng ký tài khoản + OTP, chụp/tải ảnh hiện trường private, gửi phản ánh hư hỏng, bổ sung hồ sơ, theo dõi trạng thái xử lý của riêng mình |
| **Người vận hành Drone** | `DRONE_OPERATOR` | **Mobile Expo** (`/(drone)`) | Nhận/từ chối nhiệm vụ khảo sát, xem gói công việc & tuyến/điểm tiếp cận, tải video khảo sát, nộp dataset và xem readback độ phủ |
| **Đội sửa chữa** | `REPAIR_CREW` | **Mobile Expo** (`/(crew)`) | Nhận/từ chối nhiệm vụ `FIELD`, đo kích thước & lý trình, chụp ảnh `BEFORE`/`MEASUREMENT`/`AFTER`, thi công `NORMAL`/`Fast Track`, gửi hồ sơ, chỉnh sửa theo yêu cầu, đồng bộ offline có chữ ký, xác nhận biên bản nhận việc |
| **Quản lý dự án (PM)** | `PM` | **FE Web** (`OUT_OF_SCOPE`) | Tạo/giao nhiệm vụ, chạy AI, duyệt đo đạc, duyệt phương án/sửa chữa, xem xét hồ sơ sau thi công |
| **Giám sát (Supervisor)** | `SUPERVISOR` | **FE Web** (`OUT_OF_SCOPE`) | Thẩm định định tuyến, cấp/thu hồi grant điều phối, xác nhận nghiệm thu cuối đối với NORMAL |

> **Lưu ý chặn vai trò trên Mobile:** Nếu tài khoản `PM` hoặc `SUPERVISOR` đăng nhập vào Mobile, `AuthGuard` ([app/_layout.tsx](../../app/_layout.tsx)) hiển thị thông báo chuyển sang RoadGuard Web Dashboard (`WEB_ONLY_ROLE_MESSAGE` trong [src/constants/routes.ts](../../src/constants/routes.ts)) và không mở route nghiệp vụ Mobile.

---

## 3. Quan hệ giữa Mobile với Web, Backend và AI

```mermaid
flowchart LR
  R["Reporter (Mobile)"] --> BE["RoadGuard Backend (ASP.NET Core / SQL Server / MinIO)"]
  O["Drone Operator (Mobile)"] --> BE
  C["Repair Crew (Mobile)"] --> BE
  W["PM & Supervisor (FE Web)"] --> BE
  BE <--> AI["AI Service (FastAPI / OpenDroneMap)"]
```

- **Backend là nguồn sự thật (Server Authority):** Mobile không tự quyết định quyền, trạng thái hợp lệ, mức độ nghiêm trọng cuối cùng, điều kiện `Fast Track`, hay tự gán trạng thái `VERIFIED` cho file upload.
- **Không gọi trực tiếp AI:** Mobile không suy luận AI và không gọi trực tiếp FastAPI; Drone Operator nộp dataset lên BE, còn PM kích hoạt xử lý AI trên Web.
- **Tách biệt kho file:** File media được upload trực tiếp lên Object Storage (MinIO/S3) qua presigned URL theo phiên upload của BE, sau đó chờ BE xác minh (`VERIFIED`) trước khi đính kèm vào báo cáo/dataset/hồ sơ thi công.

---

## 4. Các quy tắc sản phẩm bất biến (Product Invariants)

Theo [AGENTS.md](../../AGENTS.md), mọi màn hình và tài liệu Mobile phải tuân thủ:
- **Nhận diện thương hiệu:** Công ty TNHH Xây dựng **Bê tông Hoàng Hải**, package Android/iOS `com.hoanghai.roadguard`, URL scheme `roadguard`, email nội bộ `@hoanghai.vn`.
- **Quy tắc UD-06:** UI trong `app/` **không nhập và không hiển thị tiền, dự toán, kinh phí hoặc định mức/tiêu hao vật tư**. Chỉ dùng **phương án kỹ thuật + kích thước thực tế (m²/cm/m) + thời hạn**.
- **Danh mục 5 mã hư hỏng BTXM chuẩn** ([src/constants/defect-types.ts](../../src/constants/defect-types.ts)): `POTH_DEEP`, `DEPR_POND`, `EDGE_BRK`, `SLAB_CRK`, `SHLD_EROS`. Không dùng thuật ngữ asphalt hoặc LiDAR.
- **Hệ tọa độ:** GeoJSON/WGS84 trên wire luôn theo thứ tự `[lon, lat]`. Google Maps dẫn Crew đến defect, Operator đến rendezvous/access point.
- **BTXM:** TCVN 10380:2014; dày 18–22 cm, tấm 3,5 × 5,0 m theo quy định dự án. Pilot ĐH.05/Bình Chánh là bối cảnh tài liệu, không phải dữ liệu runtime tự tạo.

---

## 5. Công nghệ sử dụng thực tế (`SOURCE_VERIFIED`)

Đối chiếu trực tiếp từ [package.json](../../package.json), [package-lock.json](../../package-lock.json) và [app.json](../../app.json). Bảng ghi giá trị khai báo trong manifest. Ví dụ, lockfile chốt Expo `58.0.25`, Expo Router `58.0.31`, TypeScript `6.0.3`, Zustand `5.0.15`, Axios `1.20.0` và Dev Client `58.0.21`.

| Lớp | Công nghệ & phiên bản thực tế | Vai trò |
| :--- | :--- | :--- |
| **Framework & Runtime** | Expo `~58.0.25`, React Native `0.88.1`, React `19.3.0`, TypeScript `~6.0.3`, Hermes + New Architecture | Nền tảng ứng dụng đa nền tảng, ưu tiên Android-first |
| **Điều hướng** | `expo-router` `~58.0.31`, `react-native-safe-area-context`, `react-native-gesture-handler`, `react-native-reanimated` `4.7.1`, `react-native-worklets` `0.13.0` | Điều hướng file-based theo nhóm vai trò |
| **Quản lý state & dữ liệu** | `zustand` `^5.0.15`, `@tanstack/react-query` `^5.103.1`, `axios` `^1.20.0` | State phiên/UI, server-state cache và HTTP client |
| **Lưu trữ & bảo mật cục bộ** | `expo-sqlite` `~58.0.17` (`useSQLCipher: true`), `expo-secure-store` `~58.0.3`, `expo-crypto` `~58.0.8` | Cơ sở dữ liệu mã hóa SQLCipher, khóa thiết bị và lưu trữ bí mật phiên |
| **Native module tùy biến** | `modules/roadguard-offline-crypto` (Kotlin + Java + C++/JNI) | Android Keystore, ECDSA P-256, Local Media Vault AES-GCM, đồng hồ đơn điệu Time Anchor |
| **Phần cứng & media** | `expo-camera`, `expo-location`, `expo-image-picker`, `expo-media-library`, `expo-document-picker`, `expo-file-system`, `expo-video`, `react-native-webview` | Chụp ảnh, thu thập GPS, chọn tệp video, phát video và hiển thị bản đồ/tài liệu |
| **Đóng gói Dev Client** | `expo-dev-client` `~58.0.20`, plugin [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) | Chạy native modules (SQLCipher, `RoadguardOfflineCrypto`), bảo mật Android và xử lý Activity khi `fontScale` thay đổi; không khóa cỡ chữ |

Dataset mới của Operator dùng một video trong `videoFileIds`, `telemetryFileIds = []` và cặp video có `telemetryFileId = null`, `timeOffsetMilliseconds = 0`. UI hiện tại chọn video. Backend vẫn có contract telemetry và dữ liệu SRT cũ vẫn có thể xuất hiện khi đọc lại hồ sơ. Xem [luồng Operator](03-business-workflows.md#2-luồng-drone-operator-drone_operator).

## 6. Capability hiện hành và ranh giới nghiệm thu

- **Auth/Reporter:** đã tích hợp OTP `expiresAt`, recovery phiên đăng ký và reset mật khẩu Reporter; tài khoản nội bộ được hướng dẫn liên hệ quản trị viên. Mailpit local không chứng minh Gmail Ubuntu đã gửi thành công.
- **Crew:** giữ các nhánh NORMAL/Fast Track/MEASURE_ONLY, số đo theo chính sách PM và signed offline khi đủ điều kiện. “Sẵn sàng offline” phụ thuộc enrollment/snapshot/native/phiên thực tế, không phải quyền suy từ một nhãn UI.
- **Operator:** nhiệm vụ được giao, eligible drones, upload cancel/retry, video-only dataset và readback đã có implementation. Offline là tải dữ liệu trước, nháp media và manual resume; không có quyền accept/start bằng Crew signed sync.
- **UI:** Cinematic Login đã chốt tại `930097f`; các màn Auth còn lại giữ Warm Minimalism. Reporter/Crew/Operator dùng Cinematic Terrain + Warm Minimalism; logo header Reporter đã đồng bộ nền kem tại `e211b9b`. Giữ Roboto, MaterialIcons, logo chính thức và Adaptive Layout; xem [Design System](02-mobile-architecture.md#7-design-system-và-adaptive-ui).
- **Phân biệt capability và acceptance:** đủ 40 route không nghĩa mọi trạng thái đã chạy trên Android. Native production signer, Terrain UI trên OPPO/iPhone, video DJI lớn và upload bị ngắt vẫn có giới hạn tại [08](08-testing-and-acceptance.md) và [09](09-current-status.md).

## Cập nhật trạng thái 14/12/2026

FE Mobile hiện được ghi nhận tại `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9` trên `main`, trùng `origin/main`. BE contract được đối chiếu tại upstream `355e70daf2a347d752fe239c65403ea6c8379d02`; BE local `be3e32238db585e400add56a31eda472438b738f` phân kỳ và không dùng làm chuẩn.

- **Crew:** NORMAL, Signed Offline, Fast Track P1, Late Claim, recovery và handover giữ server authority. Tối ưu mở nhiệm vụ hiện hành dùng API-080 trực tiếp khi đủ ID, retain/focus lifecycle, native probe reuse và bounded API-152 reads. Source đã xác minh, còn số đo Android/HTTP hiệu năng là `NOT_MEASURED`.
- **Operator:** video custody giữ source recheck/SHA-256, byte-range, multipart journal, ETag, retry/resume, AbortSignal, Complete và VERIFIED. Mode 2/3 chỉ là thử nghiệm theo capability/feature flag trong Dev Client. Release và Android 9 giữ mode 1.
- **Reporter:** API-210/218, private binary cache, auth/session guard và cleanup được giữ. Camera Warm Minimalism, Photo Viewer zoom/pan và nhãn BottomNav `Phản ánh` đã có source checkpoint. BottomNav mới chưa có Android regression riêng.
- **Auth:** OTP expiry, cooldown, rate limit, session và recovery hiện hành tiếp tục dùng API/auth wrapper đã có.

Các trạng thái trên mô tả capability/source. Chúng không tự cấp `HTTP_VERIFIED`, `ANDROID_E2E_VERIFIED` hoặc native production acceptance.
