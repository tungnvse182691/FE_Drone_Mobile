# RoadGuard Ubuntu Standalone APK & OPPO Android 9 Acceptance — 2026-12-03

## 1. Phạm vi và baseline

- Mode: `IMPLEMENT_AND_SELF_REVIEW` (chỉ bổ sung resolver `EXPO_PUBLIC_API_BASE_URL` cho release HTTPS, test tập trung, build APK standalone ARM64 và nghiệm thu OPPO Android 9).
- FE baseline: `b7a300021605b5809d41218ee5de4b2a44afde71` trên `main` (`origin/main` ở `55fe7ba`, ahead 1 / behind 0 trước commit này). Các file WIP và untracked sẵn có trong cây làm việc được giữ nguyên.
- BE local tham chiếu: `develop` tại `3886427` (Docker sandbox local giữ nguyên, không chỉnh sửa BE/Docker/local `.env.local`).
- `NATIVE_ACCEPTANCE_VERIFIED=false` được giữ nguyên (`modules/roadguard-offline-crypto/index.ts` và Android API < 31 fail-closed).

## 2. Cấu hình hai môi trường

- `src/api/client.ts`: bổ sung `normalizeApiBaseUrl()` và ưu tiên `EXPO_PUBLIC_API_BASE_URL` trong `resolveApiBaseUrl()` (trim, bỏ dấu `/` cuối, kiểm định dạng `http(s)://` không chứa credential/query/fragment), giữ nguyên fallback `EXPO_PUBLIC_API_HOST` / `EXPO_PUBLIC_API_PORT` và mặc định `Platform.select` (`10.0.2.2:18081` trên Android, `localhost:18081` trên web) cho local dev.
- `.env.local` local (`EXPO_PUBLIC_API_HOST=127.0.0.1`, `EXPO_PUBLIC_API_PORT=18181`) và Docker `roadguard-crew-sandbox-*` giữ nguyên.
- `tests/t01-client.test.cjs`: thêm unit test xác minh `EXPO_PUBLIC_API_BASE_URL` ghi đè `EXPO_PUBLIC_API_HOST`/`PORT`, giữ nguyên fallback local và fail-closed khi URL không hợp lệ.

## 3. Xác minh server Ubuntu trước và trong nghiệm thu

- `GET https://roadguardsystem.tail79aea8.ts.net/health`: HTTP `200 Healthy`.
- `POST /api/v1/auth/android/login` + `GET /api/v1/me` + GET danh sách nhiệm vụ/phản ánh cho 3 role (`operator-duong-so-2`, `crew-duong-so-2-1`, `reporter-duong-so-2-1`): đều HTTP `200`.
- `GET /api/v1/reports/{id}/evidence/{evidenceId}/download`: HTTP `200` (`image/jpeg`, `5,094,181` bytes).
- Probe read-only `POST /api/v1/auth/reporter/password-reset/confirm` (email `.invalid`): HTTP `400`, `code: "invalid_reset_otp"`.
- Probe read-only `POST /api/v1/auth/reporter-registrations/verify` (UUID không tồn tại): HTTP `404`, `code: "not_found"`.
- Trạng thái contract OTP `3c29e1f` (API-010/011 `expiresAt`, API-012 error codes mới, Expired Pending recovery): **NOT_VERIFIED / chưa xác nhận deploy trên Ubuntu** (tài liệu bàn giao BE/FE gần nhất ghi Ubuntu ở `dd64412b` ngày 28/11 và `dd38465a` ngày 29/11; tài liệu `REPORTER-REGISTRATION-OTP.md` của `3c29e1f` ngày 02/12 ghi rõ chưa deploy Ubuntu; chưa tạo intent đăng ký hay gửi mail OTP thật trên Ubuntu).
- MinIO public HTTPS `:8443` (`https://roadguardsystem.tail79aea8.ts.net:8443/minio/health/live` và `/`): **TIMEOUT** khi kiểm tra trực tiếp không qua proxy (`URLError timed out`), khớp ghi nhận hiện trạng ở `RoadGuardSystem-develop/deploy/server/PUBLIC-MULTIPART-UPLOAD.md`. Multipart PUT trực tiếp tới `:8443` và upload video mới trên Ubuntu chưa thể hoàn tất ở phía server.

## 4. APK standalone ARM64

- Artifact: `D:\Do_AN_Drone\RoadGuard-APK\RoadGuard-1.0.0-ubuntu-arm64-b7a3000-20261203.apk`
- Rollback giữ riêng: `D:\Do_AN_Drone\RoadGuard-APK\rollback\app-release-x86_64-0E83A369.apk` (SHA-256 `0E83A36990A48C8249AF21B0D56AB7462B9E3A326994C578079A9942F4B861CD`).
- Build command: `:app:assembleRelease` với `EXPO_PUBLIC_API_BASE_URL=https://roadguardsystem.tail79aea8.ts.net/api/v1`, `-Proadguard.qaSigning=true`, `-PreactNativeArchitectures=arm64-v8a`, `--no-daemon --no-parallel --max-workers=1`, init scripts Windows short C++ path (`D:/rg-cxx-20261124`) + serial CMake + Metro `--max-workers 1` (`BUILD SUCCESSFUL in 13m 33s`, 945 tasks: 157 executed, 788 up-to-date). Log: `.cache/ubuntu-apk-release-20261203/release-build.log`.
- Application ID / Version: `com.hoanghai.roadguard`, `versionName="1.0.0"`, `versionCode=1`, `minSdkVersion=24`, `targetSdkVersion=36`.
- ABI: `arm64-v8a`.
- Size / SHA-256: `56,734,809` bytes / `cd11f36e05bbc982cba7fa4a6abc86ff54c21ab2c07c1813439c12d4f19f748d`.
- Signing: `CN=Android Debug` (QA internal signing, `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`, **không phải chữ ký production**), trùng chứng thư app đang cài trên OPPO nên cài đè bằng `adb install -r` an toàn.
- Bundle & assets: `assets/index.android.bundle` (`5,968,128` bytes Hermes bytecode, chứa `https://roadguardsystem.tail79aea8.ts.net/api/v1`); `assets/fonts/material.ttf`, `Roboto*.ttf`; `MainActivity` giữ `configChanges=0xc0000fb0` (`fontScale`), `allowBackup=false`, không `debuggable`, không `usesCleartextTraffic=true`.

## 5. Nghiệm thu thiết bị thật OPPO CPH2073 (Android 9 / API 28)

- Thiết bị: `AIRO4LK7KFNRSSW8`, `OPPO/CPH2073`, Android `9` (API `28`), `arm64-v8a,armeabi-v7a,armeabi`, 720×1600, `density=320`. Không dùng Metro, không `adb reverse` (`adb reverse --list` rỗng).
- Cài đè `adb -s AIRO4LK7KFNRSSW8 install -r`: `Success` (`firstInstallTime=2026-12-01 16:27:55` giữ nguyên, `lastUpdateTime=2026-12-03 11:08:02`).
- **Smoke chung**: Cold start không crash (`01-cold-start.png`), logo/Roboto/MaterialIcons đầy đủ; background/foreground và force-stop + reopen khôi phục phiên qua HTTPS Ubuntu (`06-crew-restored-forcestop.png`); đăng nhập/đăng xuất 3 role thành công.
- **Crew (`crew-duong-so-2-1`)**: Trang chủ (6 chưa hoàn thành / 12 hoàn thành), Công việc, Chi tiết nhiệm vụ `998f95ca` (`05-crew-home.png`..`08c-crew-profile.png`). Hàng đợi hồ sơ = `0`, Thiết bị & nhật ký (`08d-crew-device-journal.png`) hiển thị `Phiên bản Android: API 28`, fail-closed đúng (`Chưa đủ xác thực từ thiết bị để gửi ngoại tuyến`), không trộn bản ghi local sandbox.
- **Offline Android 9**: Ngắt Wi-Fi (`svc wifi disable`) + `force-stop` + mở lại app (`09-crew-offline-reopen.png`) hiển thị đúng UI khôi phục phiên; `Xem bản nháp đã lưu` (`09b-crew-offline-drafts.png`) mở được SQLCipher + SecureStore và cô lập bản nháp theo môi trường; bật lại Wi-Fi + bấm `Thử lại` (`10-crew-reconnected.png`) khôi phục phiên và tải dữ liệu Ubuntu.
- **Drone Operator (`operator-duong-so-2`)**: Trang chủ (`12-operator-home.png`), danh sách/lọc `Đang thực hiện` (`14c-operator-inprogress-list.png`), chi tiết nhiệm vụ `1bddef40` đọc lại video đã gửi (`13b-operator-readback-video.png`), chi tiết `b1870d1b` (`14d-operator-inprogress-detail.png`), màn hình Upload đọc danh sách drone hợp lệ `RG-DEMO-VIDEO-REPLAY` (`15-operator-upload-screen.png`), mở native video picker (`15c-operator-video-picker.png`), chọn video `VID20261201222434.mp4` (`18.7 MB`) xử lý và lưu cục bộ thành công (`15m-operator-video-ready.png`). Ghi nhận hiệu năng: khi chọn `DJI_0162.MP4` (`838 MB`) trên Helio P35 / Android 9, tiến trình sao lưu + băm chunk JS (`Sha256` trong `src/api/droneLocalFiles.ts:87`) + niêm phong MediaVault kéo dài > 4 phút CPU (`15k-operator-dji-check.png`). Không nộp video lên nhiệm vụ dùng chung; upload multipart `:8443` `BLOCKED/NOT_RUN`.
- **Reporter (`reporter-duong-so-2-1`)**: Cổng phản ánh dân sinh (`17-reporter-portal-guest.png`), Trang chủ (`18-reporter-home.png`), Chi tiết phản ánh (`19-reporter-detail.png`), Danh sách (`20-reporter-list.png`), Form gửi phản ánh + hộp thoại cấp quyền camera Android 9 (`21-reporter-create-form.png`, `21b-reporter-camera-perm.png`), Quên mật khẩu phân tách Nhân viên / Người phản ánh (`02-forgot-choice.png`..`04-forgot-reporter.png`). OTP đăng ký/reset Gmail thật `NOT_RUN` (chưa có xác nhận `3c29e1f` trên Ubuntu và không dùng email QA thật).
- **Mạng ngoài (4G/5G / ngắt USB)**: `NOT_RUN` — thiết bị OPPO không có SIM/dữ liệu di động (`mVoiceRegState=OUT_OF_SERVICE`, `mDataConnectionState=0`); kết nối từ điện thoại qua Wi-Fi công cộng tới HTTPS Ubuntu port 443 hoạt động không cần ADB reverse hay Metro, còn kiểm tra ngắt USB + mạng khác laptop để owner thao tác trực tiếp trên thiết bị.

## 6. Gates và tài nguyên

- `tsc --noEmit`: PASS (exit 0).
- Focused tests (`t01-client.test.cjs`, `auth-cold-restore.test.cjs`, `final-native-security.test.cjs`, `app-font-gate.test.cjs`): 55/55 PASS.
- `git diff --check -- src/api/client.ts tests/t01-client.test.cjs`: PASS.
- Secret scan diff: không chứa mật khẩu/token/signed URL.
- Dung lượng C / D / RAM: trước build `8.51 GiB` / `39.02 GiB` / `1.78 GiB`; sau build và nghiệm thu `7.47 GiB` / `38.25 GiB` / đo lại cuối phiên.
