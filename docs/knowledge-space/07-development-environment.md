# 07. Môi trường phát triển (Development Environment)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED`

## 1. Yêu cầu cài đặt cơ bản (Windows)

- **Node.js & npm:** Dùng Node.js 22 có `node:sqlite` (đã kiểm với 22.15.1) và npm. Chạy `npm ci` khi thiết lập workspace theo lockfile. [README](../../README.md)
- **Java JDK 17 và Gradle Wrapper 9.4.1:** Cặp đã dùng cho Dev Client chạy trên emulator API 34. Kiểm cấu hình Gradle đã sinh và công cụ đã cài trước lượt build mới. [Worklog build](../worklogs/ANDROID-FONT-SCALE-NAVIGATION-20261130.md)
- **Android SDK, NDK & CMake:**
  - Dùng `compileSdk`, `targetSdk`, `minSdk` và NDK theo cấu hình Gradle đã sinh cho workspace.
  - Chuẩn bị `platform-tools` (`adb`), `build-tools`, NDK, CMake và Ninja theo cấu hình native. Module `roadguard_storage` khai báo CMake tối thiểu `3.22.1`.
- **Công cụ quan sát thiết bị thật (tùy chọn nhưng khuyến nghị):** `scrcpy` chính thức từ GitHub (hiển thị màn hình điện thoại Android qua USB trên Windows để QA/demo trực quan).

---

## 2. Backend Docker Sandbox & Cấu hình cổng

- **Docker Sandbox QA:** Chạy stack Backend RoadGuard (ASP.NET Core API + SQL Server + MinIO + Mailpit) ánh xạ API tại `http://127.0.0.1:18181/api/v1` (mặc định trong [src/api/client.ts](../../src/api/client.ts) là cổng `18081` nếu không cấu hình biến môi trường).
- **Cấu hình kết nối cho FE Mobile:** Tạo tệp `.env.local` tại thư mục gốc `FE_AppMobile` (tệp này nằm trong `.gitignore`, **không commit**):
  ```ini
  EXPO_PUBLIC_API_HOST=127.0.0.1
  EXPO_PUBLIC_API_PORT=18181
  ```
  - **Trên Android Emulator:** Nếu không set `EXPO_PUBLIC_API_HOST`, app tự trỏ `10.0.2.2:<port>`. Nếu dùng `127.0.0.1`, cần thiết lập `adb reverse`.
  - **Trên thiết bị Android thật qua USB:** Dùng `127.0.0.1` kết hợp `adb reverse` (ổn định nhất, không phụ thuộc tường lửa Wi-Fi LAN), hoặc đặt `EXPO_PUBLIC_API_HOST=<IP LAN máy tính>`.
- **Thông tin tài khoản QA / dữ liệu seed:** Lấy từ kênh bàn giao nội bộ được cấp quyền của nhóm BE/QA; **không** lưu mật khẩu hay manifest tài khoản QA trong mã nguồn hoặc Knowledge Space.

---

## 3. Chạy Metro, Expo Dev Client & Kết nối thiết bị

> **Quan trọng:** App sử dụng `SQLCipher` và native module `RoadguardOfflineCrypto`, nên **Expo Go không hỗ trợ đầy đủ** (không có SQLCipher và native crypto fail closed). Để kiểm thử thực tế cần **Expo Debug Dev Client**.

### 3.1. Chạy Metro Bundler (cổng `8081`)
```powershell
npx expo start --dev-client --port 8081
```

### 3.2. Thiết lập ADB Reverse (cho Emulator hoặc thiết bị thật qua USB)
Chạy `adb devices -l` để chọn thiết bị, rồi nhập serial tại dấu nhắc.

```powershell
adb devices -l
$serial = Read-Host 'Serial của thiết bị Android'
adb -s $serial reverse tcp:8081 tcp:8081
adb -s $serial reverse tcp:18181 tcp:18181
adb -s $serial reverse --list
```

Với USB, bật USB Debugging và xác nhận máy tính đã được thiết bị cấp quyền. Có thể chạy `scrcpy -s $serial --max-size=1024 --max-fps=30 --no-audio` để quan sát.

---

## 4. Hướng dẫn Build Debug Dev Client an toàn trên Windows

Do ứng dụng có nhiều thư viện C++ (Reanimated, Worklets, Gesture Handler, JNI), khi build trên máy Windows 16 GB RAM cần tuân thủ các nguyên tắc sau để tránh lỗi OOM và giới hạn đường dẫn `MAX_PATH` (260 ký tự):
1. **Chỉ build đúng ABI mục tiêu:**
   - Emulator Windows: `-PreactNativeArchitectures=x86_64`
   - Thiết bị Android thật 64-bit: `-PreactNativeArchitectures=arm64-v8a`
   - Lưu ý: Kiểm ABI thực tế của APK sau build và dùng APK đã kiểm phù hợp với thiết bị đích.
2. **Đường dẫn staging ngắn & giới hạn song song:**
   - Đặt `TEMP`, `TMP`, `GRADLE_USER_HOME` và `roadguard.native.cxxRoot` vào thư mục đường dẫn ngắn trên ổ `D:`.
   - Dùng cờ Gradle `--no-daemon --no-parallel --max-workers=1` và giới hạn bộ nhớ JVM hợp lý (ví dụ `-Xmx2048m -XX:MaxMetaspaceSize=512m`).
   - Không chạy đồng thời Metro, TypeScript check hoặc full regression trong lúc đang biên dịch C++ Gradle.
3. **Không chạy `expo prebuild --clean` bừa bãi:** Giữ nguyên cấu hình native đã xác minh (`MainActivity` có `fontScale`, `withRoadGuardAndroidSecurity.js`, SQLCipher, Hermes).
4. **Kiểm tra APK sau build:** Dùng `aapt` từ Android SDK Build Tools đã cài. `badging` kiểm package, SDK và ABI. `xmltree` kiểm `android:allowBackup` của application và `android:configChanges` của `MainActivity`, trong đó `fontScale` có thể hiện bằng bit `0x40000000`.

   ```powershell
   $apk = Read-Host 'Đường dẫn APK'
   aapt dump badging $apk
   aapt dump xmltree $apk AndroidManifest.xml
   ```

   Nguồn cấu hình được Git quản lý gồm [app.json](../../app.json), [plugin Android](../../plugins/withRoadGuardAndroidSecurity.js) và [module native](../../modules/roadguard-offline-crypto/). Thư mục `android/` do workspace sinh ra.

---

## 5. Quy tắc Storage Hygiene bắt buộc

Theo mục `4.1` của [AGENTS.md](../../AGENTS.md):
- **Đo dung lượng trống ổ C và D** trước khi build, test lớn hoặc kéo Docker image (lưu ý `pagefile.sys` trên ổ C).
- **Tái sử dụng** cache, Gradle wrapper, fixture và APK hiện có; gom các thay đổi liên quan vào cùng một lần build, không nhân bản APK cho từng chỉnh sửa nhỏ.
- **Cô lập và dọn dẹp file tạm** đúng phạm vi do lượt chạy tạo ra; tuyệt đối không tự ý xóa dữ liệu lịch sử, database, media vault, journal pending hoặc APK rollback chưa được duyệt.
- **Không tạo ổ ảo / ổ R** và không commit `.cache/`, APK, `.cxx/`, build output hoặc log tạm lên Git.
