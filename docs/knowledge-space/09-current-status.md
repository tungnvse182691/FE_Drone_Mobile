# 09. Trạng thái hiện tại của dự án (Current Status)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28`.

---

## 1. Bảng tổng hợp trạng thái theo hạng mục

| Hạng mục | Trạng thái | Căn cứ & Ghi chú |
| :--- | :---: | :--- |
| **Xác thực, phiên, Role Guard (3 vai trò Mobile)** | `SOURCE_VERIFIED` | Root `<Stack />`, `AuthGuard`, single-flight refresh, `SecureStore`, chặn vai trò Web (`PM`/`SUPERVISOR`) |
| **Reporter (đăng ký OTP, upload private, tạo/bổ sung/tra cứu phản ánh)** | `SOURCE_VERIFIED` | Đầy đủ route `(reporter)`, API wiring và unit/targeted tests; E2E thiết bị thật cần chạy tiếp trên bộ Dev Client ARM64 |
| **Drone Operator — UI, nháp video và danh sách ngoại tuyến** | `RUNTIME_VERIFIED` *(phần UI/local & emulator)* | Đã kiểm chứng trên emulator API 34 ([OPERATOR-SURVEY-TYPE-20261130.md](../worklogs/OPERATOR-SURVEY-TYPE-20261130.md), [OPERATOR-LOCAL-UI-VIDEO-ONLY-20261130.md](../worklogs/OPERATOR-LOCAL-UI-VIDEO-ONLY-20261130.md)); HTTP upload/nộp dataset mới và E2E OPPO `NOT_RUN` trong checkpoint video-only. Dataset mới chỉ có video (`telemetryFileIds = []`, cặp video có `telemetryFileId = null`, `timeOffsetMilliseconds = 0`). UI không chọn SRT mới. Backend và dữ liệu lịch sử vẫn hỗ trợ telemetry |
| **Repair Crew — một ca NORMAL offline closeout** | `RUNTIME_VERIFIED` *(emulator API 34)* | Đạt `NORMAL_OFFLINE_CLOSEOUT_PASS` ngày `2026-11-30`: Crew sync → PM `ACCEPT` → Supervisor `Confirmed` → Mobile readback & khóa hành động sau nghiệm thu. Phạm vi là fixture NORMAL đã chạy. [Worklog](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md) |
| **Repair Crew — FIELD** | Evidence theo từng ca | Kết quả Android/HTTP và giới hạn readback ghi theo workflow, môi trường và fixture. [Worklog Crew FIELD](../worklogs/CREW-FUNCTIONAL-ACCEPTANCE-20261128.md) |
| **Server Time Anchor (`elapsedRealtime` + `BOOT_COUNT`)** | `RUNTIME_VERIFIED` *(emulator API 34)* | Đạt `TIME_ANCHOR_ANDROID_PASS` ngày `2026-11-30` (bao gồm kiểm chứng đổi đồng hồ wall-clock, `force-stop`, reboot tăng `BOOT_COUNT` và fallback schema 1) |
| **Sửa lỗi điều hướng khi đổi `fontScale` Android** | `RUNTIME_VERIFIED` *(emulator API 34)* | Đã bổ sung `fontScale` vào [plugins/withRoadGuardAndroidSecurity.js](../../plugins/withRoadGuardAndroidSecurity.js) và xác minh không tạo trùng React root ([ANDROID-FONT-SCALE-NAVIGATION-20261130.md](../worklogs/ANDROID-FONT-SCALE-NAVIGATION-20261130.md)) |
| **SQLCipher DB & Local Media Vault (AES-256-GCM)** | `SOURCE_VERIFIED` / `RUNTIME_VERIFIED` *(emulator API 34)* | Đã chạy trên emulator API 34; trên thiết bị thật Android 9 ARM64 hiện là `NOT_VERIFIED` (chưa cài Dev Client ARM64) |
| **Native Security Acceptance (`NATIVE_ACCEPTANCE_VERIFIED`)** | `NOT_VERIFIED` (`false`) | Giữ `NATIVE_ACCEPTANCE_VERIFIED = false` đến khi có bằng chứng thiết bị thật + .NET interop + restart/custody đầy đủ |
| **Handover 42A (export/import gói mã hóa chéo thiết bị)** | `OUT_OF_SCOPE` | Mobile đã ngừng export/import 42A từ `2026-11-28`; không nằm trong phạm vi nghiệm thu |
| **RF-03 Crew Field UI Polish** | `IN_PROGRESS` | Đang có WIP tại `app/(crew)/field-review.tsx`, `src/utils/crew-field-presentation.ts` và các test liên quan; acceptance hiện `NOT_RUN` |
| **Android 9 (API 28) QA Compatibility trên thiết bị thật** | `IN_PROGRESS` | `HOST_TEST_VERIFIED` tại `40c0de4` (30/30, 114/114 và interop). APK/OPPO và signed FIELD/NORMAL API 28 `NOT_RUN` |

---

## 2. Các giới hạn đã biết (Known Limitations)

1. **Giới hạn Android API 31 trong native crypto baseline xuất bản (`64e2c92`):**
   - `RoadguardOfflineCryptoModule.kt` hiện chặn cứng `Build.VERSION.SDK_INT < 31` do gộp chung `PURPOSE_AGREE_KEY` (ECDH, yêu cầu thật API 31 của Android) với `PURPOSE_SIGN` (ECDSA P-256, Android hỗ trợ từ API 23).
   - Thiết bị thử nghiệm thật hiện có (OPPO A31, Android 9 / API 28, `arm64-v8a`) đã xác nhận kết nối ADB, `mobile-mcp`, screenshot, UI hierarchy và thao tác input không bị ColorOS chặn, nhưng chưa có bằng chứng runtime native cho `isInsideSecureHardware()`, `BOOT_COUNT` và `SQLCipher` trên chip ARM64.
2. **Đọc/bootstrap chi tiết Repair Item (`P5-G02`):**
   - Theo [01_Crew-Screen-API-Matrix.md](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md), Crew không có quyền gọi trực tiếp một số endpoint đọc item/lịch sử của PM (`API-141`/`148`); cần giữ chặt nguồn bootstrap từ BE và không nhầm `eligibility` ETag với `RepairItem` rowversion.
3. **Tích hợp phần cứng bay Drone:**
   - Không tích hợp DJI SDK tự động hút video; Operator chọn tệp từ bộ nhớ thiết bị và app bảo toàn metadata/checksum.

---

## 3. Công việc đang triển khai (WIP — không tính là đã hoàn tất)

Tại thời điểm bàn giao ngày 01/12/2026, `ab177fc` là baseline triển khai local. `40c0de4` là checkpoint probe local sau đó. Hai luồng dưới đây nằm ngoài commit publication tài liệu.
- **RF-03 Crew Field Presentation & Feedback:** Chỉnh sửa giao diện/hiển thị `field-review.tsx` và bộ test tương ứng (`NOT_RUN` trên thiết bị thật).
- **Android 9 QA Compatibility & Native Probe:** Đã đến điểm dừng host. Tiếp tục sau khi đủ bằng chứng cách ly QA và có APK ARM64 phù hợp. Giữ `NATIVE_ACCEPTANCE_VERIFIED = false`.

---

## 4. Các bước tiếp theo dự kiến

1. **Hoàn tất & duyệt phương án Android 9 QA Compatibility** (cô lập hoàn toàn khỏi production, giữ nguyên chữ ký ECDSA P-256 thật và BE verification thật).
2. **Build một lần duy nhất Debug Dev Client `arm64-v8a`** sau khi chốt WIP RF-03 và Android 9 compatibility (tuân thủ Storage Hygiene và giới hạn tài nguyên Windows).
3. **Chạy smoke & nghiệm thu thực tế trên điện thoại Android thật** (kết nối Metro `8081` + Docker sandbox `18181` qua `adb reverse`, giám sát trực quan qua `scrcpy`):
   - Xác minh runtime `SQLCipher`, `LocalMediaVault`, `BOOT_COUNT`, `isInsideSecureHardware`.
   - Smoke đầy đủ các luồng Reporter, Operator, Crew (camera thật, GPS thật, offline/reconnect, `force-stop`/restart).
4. **Cập nhật worklog & trạng thái nghiệm thu** sau khi có bằng chứng thực thi thực tế.
