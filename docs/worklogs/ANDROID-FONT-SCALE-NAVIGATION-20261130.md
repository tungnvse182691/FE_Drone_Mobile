# Android font scale — điều hướng Expo Router

## Authority và phạm vi

- Mode IMPLEMENT_AND_SELF_REVIEW; baseline `151a9da`, nhánh `main`.
- Owner duyệt riêng: "Duyệt sửa native và build kiểm chứng" sau khi được thông báo thêm `fontScale` vào MainActivity và plugin Android, build/cài đè giữ dữ liệu.
- Chỉ đổi xử lý configuration change của MainActivity. Không sửa BE/Web, auth/role guard, Root Stack, node_modules hoặc dữ liệu pending.

## Root cause đã tái hiện

- MainActivity trước sửa thiếu `fontScale` trong `android:configChanges`.
- Khi đổi font Android 1.0 ↔ 1.15, Android tạo lại Activity. React surface cũ tháo bất đồng bộ và ExpoRoot mới mount có thể chồng thời gian.
- Expo Router có registry toàn cục trong `useLinking.native.js` và `routingQueueContext.js`; overlap gây đúng hai lỗi owner gửi: linking nhiều nơi và nhiều container tiêu thụ imperative routing queue.
- Source `app/_layout.tsx` chỉ có một Root Stack. Không thêm NavigationContainer để xử lý lỗi.
- Log trước sửa: 21:46:38 PID 13334 rootTag 1 → 11, cả hai lỗi; 21:51:13/23 PID 14149 rootTag 1 → 11 rồi linking error; tái hiện lại 22:01:40 PID 14703 rootTag 11, banner lỗi xuất hiện và màn nháp quay về Home.
- Evidence: `.cache/operator-survey-type-20261130/navigation-before.log`, `before-navigation-font-scale.png`.

## Sửa source

- `plugins/withRoadGuardAndroidSecurity.js`: hợp nhất `fontScale` vào các configChanges hiện có bằng Set, không mất cờ cũ hoặc thêm trùng khi regenerate.
- Áp dụng tương ứng vào Manifest local sinh sẵn để build. `android/` không được track; plugin là source tái tạo cấu hình.
- RN hiện hành có `ReactActivity.onConfigurationChanged` chuyển tiếp cho delegate; `DeviceInfoModule.kt` nhận fontScale mới và emit Dimensions. Không khóa cỡ chữ hoặc tắt hỗ trợ accessibility.
- `tests/final-native-security.test.cjs`: kiểm template regenerate có đúng một fontScale, giữ cờ gốc; giữ test idempotence và security config trước đây. Test không phụ thuộc Manifest local bị ignore.

## Kiểm chứng trước build

- Test fontScale trước fix: FAIL (0 thay vì 1). Sau fix, `node --test tests/final-native-security.test.cjs`: 3/3 PASS.
- Full regression của diff Operator trước thay đổi native: 2559/2559 PASS; không chạy lại toàn bộ cho một cờ Manifest. Native proof phải có build/Android riêng.
- Lượt build đầu `:app:assembleDebug -PreactNativeArchitectures=x86_64 --no-daemon --max-workers=2` thất bại do LLVM out-of-memory khi Ninja chạy nhiều C++ job. TypeScript chạy cùng thời điểm cũng bị V8 process OOM; không coi lượt đó PASS.
- Ninja `-j1 reanimated` và Gesture Handler chạy thành công. App CMake sau đó gặp `Filename longer than 260 characters` ở object RNGestureHandler; không phải lỗi source navigation.
- Retry cuối dùng `tests/native-probe/windows-build.gradle`, `-Droadguard.native.cxxRoot=D:/rg-cxx-20261124` và init script riêng của lượt chạy để giới hạn CMake compile/link pool bằng 1. Gradle `--no-daemon --no-parallel --max-workers=1`, chỉ ABI `x86_64`, task `:app:assembleDebug`. Không bật storage probe hoặc release QA overlay; không clean/xóa cache/sửa node_modules.
- Log: `.cache/operator-survey-type-20261130/navigation-build-final.log`. Init script tạm nằm trong `navigation-build-tmp`; chỉ điều chỉnh scheduling của compiler.

## Kết quả cuối

- Build cuối: **BUILD SUCCESSFUL in 21m 6s**, 558 actionable tasks (51 executed, 507 up-to-date), exit 0. Dùng Gradle wrapper 9.4.1, JDK 17 trên D, hai init script nêu trên; không build lại sau kết quả này.
- APK `android/app/build/outputs/apk/debug/app-debug.apk`: 118925138 byte, cập nhật 22:29:52 ngày 30/11/2026. `aapt2 dump xmltree` xác nhận MainActivity configChanges `0xc0000fb0`, có bit `fontScale` (`0x40000000`).
- `adb -s emulator-5554 install -r .../app-debug.apk`: **Success**. `lastUpdateTime=2026-11-30 22:30:49`, `firstInstallTime=2026-11-24 19:05:46` giữ nguyên; không uninstall/clear data.
- TypeScript chạy riêng sau build: `node --max-old-space-size=4096 node_modules/typescript/bin/tsc --noEmit`, exit 0, không diagnostic; log `typecheck-final.log`.
- Targeted native config sau sửa: 3/3 PASS. Diff check PASS. Không chạy lại full regression cho một cờ Manifest.
- Sau cài đè, hai Metro cũ trên 8081 không phản hồi HTTP; dừng đúng hai tiến trình Expo cũ và mở một Metro localhost 8081, không reset cache. Metro status đã trả `packager-status:running`.
- Runtime sau cài đè: **PASS** cho ca tái hiện đã xác định. PID 15997, MainActivity Window 818e799, rootTag 1 lúc 22:40:28; đổi font 1.0 → 1.15 → 1.0 vẫn cùng PID/window, không tạo React root mới. Nháp task `25324063-5559-4c70-9283-d0ec321e09d6` giữ ngày 30/11/2026, giờ tạm chọn 22:43 và trạng thái chưa lưu. Kích thước chữ thực tế tăng ở 1.15; không khóa accessibility scaling.
- Log `navigation-after.log` chỉ có một lần Running main rootTag 1, không có hai lỗi linking/routing queue trước sửa. Screenshot `after-navigation-font-scale.png` ở 1.15, `after-local-draft-polish.png` sau khôi phục 1.0. BACK vẫn cảnh báo thay đổi chưa lưu; chỉ bỏ lựa chọn giờ tạm, không thay nháp đã lưu.
- API reverse 18181 đã khôi phục; nút quay lại kết nối và "Thử lại" đã đưa app về Trang chủ Operator. Không có HTTP upload/dataset mutation trong lượt này.

## Storage/artifact

- Trước build C 0.48 GiB, D 42.50 GiB. Dùng TEMP/TMP/java.io.tmpdir tại `.cache/operator-survey-type-20261130/navigation-build-tmp`, Gradle cache hiện có trên D.
- Build output dùng lại `android/app/build/outputs/apk/debug/app-debug.apk`; không tạo bản sao APK.
- Sau hoàn tất: C 3.00 GiB, D 41.51 GiB (dung lượng hệ thống có thể thay đổi do tiến trình khác). Giữ APK Dev Client mới, output native tại `D:/rg-cxx-20261124`, log build và screenshot cần để truy vết.
- Đã cleanup đúng 32 file LLVM crash `.cpp/.sh` do lượt build này sinh trong `navigation-build-tmp`, tổng 103.47 MiB, sau khi compiler dừng và xác minh đường dẫn. Không xóa cả thư mục TEMP vì Metro hiện tại đang dùng cache trong đó. Giữ init script scheduling nhỏ và cache đang hoạt động; không có đề xuất tự xóa artifact lịch sử.
- Không xóa dữ liệu lịch sử, database, media, journal hoặc key. Không uninstall/clear app.
