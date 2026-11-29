# Crew — tinh chỉnh khối ảnh bằng chứng (29/11/2026)

## Phạm vi và baseline

- Owner yêu cầu thu gọn nút X và thiết kế lại nhóm ba thao tác của ảnh tại Hồ sơ hiện trường.
- Mode: IMPLEMENT_AND_SELF_REVIEW; baseline `main` tại `275ca18ed0376c8a949645e05164ba8ecc7de68f`, đã fetch `origin/main`, không có tracked WIP trước sửa.
- Áp dụng Product Design/Expo và hướng dẫn UI local phù hợp: hierarchy, Android touch target, tokens hiện hành, press feedback/reduced motion.

## Thay đổi

- `app/(crew)/field-review.tsx`: ảnh nháp thành từng hàng ảnh + tiêu đề/mục đích/thông tin; nút tải rộng theo nhóm; chụp/chọn ảnh ở cuối nhóm. Dấu X 18dp, nền tròn 28dp, vùng chạm 48dp và CrewPressable.
- `src/components/crew/CrewPhotoInfo.tsx`: thêm biến thể trigger inline opt-in; giữ trigger mặc định cho ảnh hồ sơ đã gửi và giữ nguyên modal/metadata.
- Hai test liên quan: xác nhận xóa rồi hủy giữ nháp; mở/đóng thông tin ảnh cho cả trigger mặc định/inline và reduced motion.
- Giữ nguyên handler, điều kiện hiển thị/disabled, upload/cancel/verification/progress, signed mode, quyền, validation, GPS/thời gian chụp, draft/journal/recovery. Không sửa API/BE/native/tokens/dependency hoặc màn khác.

## Evidence thực thi

- `npx tsc --noEmit`: PASS, exit 0.
- `node --test tests/crew-photo-gps.test.cjs tests/crew-field-feedback-state.test.cjs`: PASS 33/33.
- `node --test --test-concurrency=4 tests/*.test.cjs`: PASS 2491/2491, fail/skipped/cancelled 0, exit 0; 284163 ms. Chỉ chạy một lượt sau khi source ổn định.
- Android 14, emulator `emulator-5554`, package `com.hoanghai.roadguard`, Dev Client hiện có và Metro Fast Refresh. UI mới được xác nhận bằng hierarchy có `Ảnh 1`, trigger inline, X mới và screenshot.
- Kiểm trực tiếp: scroll tới nhóm ảnh; mở thông tin thấy GPS/thời gian/nguồn riêng của ảnh, Android Back đóng; bấm X mở xác nhận, chọn Hủy để giữ ảnh. Không xác nhận xóa, tải ảnh hay gửi hồ sơ. Nghiệm thu upload/nghiệp vụ mới: NOT_RUN, ngoài phạm vi polish.
- Before/after lưu ngoài Git tại `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/evidence-ui/before.png` và `after.png`; full log cùng thư mục `regression.log`.
- Tự review toàn diff và caller: chỉ ảnh nháp dùng inline; ảnh đã gửi giữ grid/trigger hiện có. `git diff --check` PASS. Icon/UD-06 scan không có vi phạm mới; diff không thêm credential/URL/log dữ liệu.
- Chưa nghiệm thu trực tiếp nhiều ảnh, font hệ thống lớn hoặc mọi trạng thái upload trên Android; trạng thái authority/offline/upload được kiểm qua regression và điều kiện source giữ nguyên.
- Bảo toàn untracked cũ; không build APK, push, đổi branch, xóa dữ liệu hoặc tạo fixture.
