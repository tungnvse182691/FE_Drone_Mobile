# 07. Môi trường phát triển (Development Environment)

> Cập nhật: `2026-12-14` · [Baseline FE/BE/runtime](00-README.md#1-baseline-và-authority). Các lệnh là hướng dẫn, không được thực thi trong task cập nhật Markdown này.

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
  - **Ưu tiên cao nhất:** `EXPO_PUBLIC_API_BASE_URL` đầy đủ ghi đè HOST/PORT. Khi dùng local QA phải kiểm không còn biến full URL của bản release trong shell/build config. Resolver chỉ nhận HTTP(S), không credential/query/fragment. Không tự đổi endpoint trong task UI/docs; chuyển môi trường còn ảnh hưởng binding/journal.
  - **Trên Android Emulator:** Nếu không set `EXPO_PUBLIC_API_HOST`, app tự trỏ `10.0.2.2:<port>`. Nếu dùng `127.0.0.1`, cần thiết lập `adb reverse`.
  - **Trên thiết bị Android thật qua USB:** Dùng `127.0.0.1` kết hợp `adb reverse` (ổn định nhất, không phụ thuộc tường lửa Wi-Fi LAN), hoặc đặt `EXPO_PUBLIC_API_HOST=<IP LAN máy tính>`.
- **Thông tin tài khoản QA / dữ liệu seed:** Lấy từ kênh bàn giao nội bộ được cấp quyền của nhóm BE/QA; **không** lưu mật khẩu hay manifest tài khoản QA trong mã nguồn hoặc Knowledge Space.
- **Runtime đã ghi nhận:** Docker API `develop-3886427`, SQL/Mailpit healthy, MinIO running; Metro 8081 running, ADB có emulator-5554 ở checkpoint Operator 04/12. Đây là snapshot trong [worklog](../worklogs/OPERATOR-TERRAIN-UI-20261204.md), không phải health probe được lặp trong task docs. Mailpit local không phải SMTP Gmail production.
- **Đồng bộ API khi được giao riêng:** tái dùng `Dockerfile.Handoff`, Compose/overlay và SDK/runtime cache; build riêng target API khi có delta, giữ DB/fixtures/rollback, không chạy migration nếu không có delta. [Quy trình đã thực thi](../worklogs/BE-DOCKER-SYNC-20261128.md), [lượt OTP 3886427](../worklogs/REPORTER-OTP-CONTRACT-SYNC-20261202.md). Không tự pull/merge/rebuild chỉ vì remote tiến lên.

---

## 3. Chạy Metro, Expo Dev Client & Kết nối thiết bị

> **Quan trọng:** App sử dụng SQLCipher và RoadguardOfflineCrypto; Expo Go không đủ để nghiệm thu. **Debug Dev Client** có native modules/font tương ứng mới nhận JS từ Metro. **Standalone release** chứa bundle lúc build, không tự nhận source từ GitHub/Metro. Fast Refresh không chứng minh APK owner đang dùng đã cập nhật.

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
   - Tái dùng đường dẫn staging ngắn, native cache và cấu hình `TEMP`/`TMP`/`GRADLE_USER_HOME`/`roadguard.native.cxxRoot` đã được cấp cho workspace. Không tự di chuyển cache/source hoặc tạo ổ ảo để rút ngắn path.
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

5. **Trước cài đè:** đối chiếu package/certificate/versionCode/ABI với app đích, bảo toàn data và rollback; không uninstall/clear data. Build native phải được owner cấp phạm vi riêng, gom thay đổi và tránh nhiều lượt khi C/RAM thấp. Release signing production và QA internal signing phải được ghi rõ, không gán nhầm.

---

## 5. Quy tắc Storage Hygiene bắt buộc

Theo mục `4.1` của [AGENTS.md](../../AGENTS.md):
- **Đo dung lượng trống ổ C và D** trước khi build, test lớn hoặc kéo Docker image (lưu ý `pagefile.sys` trên ổ C).
- **Tái sử dụng** cache, Gradle wrapper, fixture và APK hiện có; gom các thay đổi liên quan vào cùng một lần build, không nhân bản APK cho từng chỉnh sửa nhỏ.
- **Cô lập và dọn dẹp file tạm** đúng phạm vi do lượt chạy tạo ra; tuyệt đối không tự ý xóa dữ liệu lịch sử, database, media vault, journal pending hoặc APK rollback chưa được duyệt.
- **Không tạo ổ ảo / ổ R** và không commit `.cache/`, APK, `.cxx/`, build output hoặc log tạm lên Git.

## 6. APK inventory đã đối chiếu

Các đường dẫn dưới đây là **vị trí artifact local**, không phải link GitHub; APK không được commit. Cả bốn artifact: package `com.hoanghai.roadguard`, versionName 1.0.0/versionCode 1, minSdk 24/targetSdk 36. Không suy source/endpoint chỉ từ tên hoặc timestamp file.

| Artifact local | Kích thước / ABI | Vai trò và giới hạn |
| --- | --- | --- |
| `android/app/build/outputs/apk/release/app-release.apk` | 56.734.809 B, ARM64 | Khớp SHA256 của standalone Ubuntu pre-redesign trong worklog 03/12; mốc source bàn giao b7a3000 + thay đổi resolver ở lượt build đó. Không chứa Terrain mới. Chữ ký QA Android Debug, không phải production signing. |
| `RoadGuard-APK/Ban_Cu_ChuaUI_3_12_V2.apk` (thư mục artifact cạnh repo) | 93.063.976 B, ARM64 + x86_64 | APK đa kiến trúc owner giữ trước redesign. **Source SHA và endpoint chưa xác định**, không gán bằng tên file. |
| `android/app/build/outputs/apk/debug/app-debug.apk` | 114.163.747 B, ARM64, debuggable, artifact 02/12 | Dev Client có thể nhận JS Metro tương thích; file tồn tại không chứng minh đang được cài/chạy. |
| `.cache/oppo-arm64-build-20261201/rollback-x86_64.apk` | x86_64, debuggable | Rollback Dev Client emulator, không phải APK ARM64 cho OPPO. |

SHA256 release: `cd11f36e05bbc982cba7fa4a6abc86ff54c21ab2c07c1813439c12d4f19f748d`.
SHA256 APK đa kiến trúc: `904f07b90dbb304c60b3d6cad0c5307a0ba83f201360e262875a933500ef6804`.

Đích bàn giao release ghi trong worklog lịch sử không còn là vị trí file hiện hữu được audit; dùng hash để nhận diện artifact thực tế thay vì tạo đường dẫn owner giả. [Worklog Ubuntu/OPPO](../worklogs/UBUNTU-APK-RELEASE-OPPO-ACCEPTANCE-20261203.md) ghi bundle/config/signing và smoke có giới hạn. Không biến mốc Ubuntu trong worklog thành SHA live hiện tại.

**Standalone Terrain UI mới: NOT_RUN; chưa có evidence build.** Không dùng Dev Client đang hiện source/WIP để quảng bá APK Terrain đã có.

## 7. Tài nguyên: số đo và bài học theo thời điểm

- Worklog Operator 04/12 ghi C 14,49 → 5,72 GiB, D 38,88 → 38,86 GiB; đó là biến động **toàn máy**, không quy hết cho UI/test. Các lượt C thấp/RAM thấp cần đo lại trước hành động nặng.
- Owner/audit đã ghi bối cảnh lịch sử C gần 0,2 GiB, pagefile khoảng 24,3 GiB, WSL swap trong Temp nhiều GiB; Docker VHDX nằm trên D. Chưa tìm được đầy đủ raw measurement cho mọi con số lịch sử này trong repo: chỉ dùng làm bài học, không khẳng định nguyên nhân hoặc trạng thái hiện tại. VHDX trên D không ngăn pagefile/Temp/swap trên C tăng.
- Preflight docs 04/12 lúc 15:50 (+07): C **9.749.921.792 B** (~9,08 GiB), D **41.713.590.272 B** (~38,85 GiB), available RAM 609.432 KiB (~0,58 GiB). Đây là số đo ở thời điểm đó, không dùng để suy tài nguyên của lần build sau.
- Đo C/D/RAM mới, cân nhắc build tuần tự và tái dùng cache trước khi báo blocker. Không tự chỉnh pagefile, dừng ứng dụng owner, prune Docker/xóa volume/DB hoặc chuyển dữ liệu. Không cleanup cache/artifact ngoài đường dẫn owner đã duyệt; chỉ dọn tạm của đúng lượt chạy theo AGENTS.

## Cập nhật môi trường 14/12/2026

- FE checkpoint hiện hành là `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9` trên `main`, đã đồng bộ `origin/main`. BE contract pin là upstream `355e70daf2a347d752fe239c65403ea6c8379d02`; BE local `be3e32238db585e400add56a31eda472438b738f` không làm chuẩn.
- Samsung Note20 đang được nhận diện ở profile đã ghi nhận với serial `RF8N81002TD`, model `SM-N980F`, Android 13. Metro 8081 là môi trường Dev Client hiện hành. Không restart Metro/ADB/Docker trong lượt cập nhật docs.
- `EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS` là cờ Dev Client cho `SURVEY_VIDEO`. Source hiện tại chọn 3 khi giá trị là `3`, 1 khi là `1`, mặc định 2 trong Dev Client có parallel reads. Ngoài Dev Client hoặc khi capability đọc song song không có, source chọn 1. Không bật mode 3 cho release khi chưa nghiệm thu.
- Không build APK, không thay endpoint Ubuntu, không thao tác Docker hoặc tạo artifact mới trong checkpoint tài liệu này.

Storage Hygiene vẫn áp dụng cho mọi lượt build/test sau này.
