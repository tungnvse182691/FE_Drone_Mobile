# Operator Terrain — implementation

04/12/2026, Asia/Saigon. APPROVED_IMPLEMENTATION / IMPLEMENT_AND_SELF_REVIEW.
NATIVE_ACCEPTANCE_VERIFIED=false.

## Baseline và phạm vi

HEAD 022c3d4, main, origin/main b7a3000, ahead 15 / behind 0 sau fetch.
Owner duyệt 17 demo tại .cache/operator-terrain-concepts-20261204; tái dùng 22 baseline và mapping trong BAO-CAO-OPERATOR-TERRAIN.md.
Chỉ UI của 10 route drone và component con. Giữ API, dữ liệu, guards, journal, upload, recovery, Roboto, MaterialIcons và các fix Android 9. Không thao tác OPPO, native build, Ubuntu, BE hoặc push.
WIP ngoài phạm vi: Login + tests/helpers/roadfe-screen.cjs + tests/login-ui01.test.cjs + tests/package45-auth.test.cjs, 10 Knowledge Space docs; untracked cũ giữ nguyên. Operator sạch lúc bắt đầu.
Tài nguyên đầu task: C 15,555,723,264 B; D 41,750,458,368 B; RAM khả dụng 2,580,504 KiB. Snapshot mới trước artifact: C 15,494,197,248 B; D 41,750,458,368 B; RAM 2,146,572 KiB.

## Các checkpoint đã được owner cho phép

1. UI-01: shared appearance/header/nav, Home và danh sách.
2. UI-02: detail/decline/work-package/map/drone presentation.
3. UI-03: dataset/video/preparing/upload/verify/retry/recovery.
4. UI-04: sync/log/profile/modal.
5. UI-05: adaptive responsive/accessibility/consistency/final acceptance.

## UI-01

Operator opt-in Terrain dùng warm tokens; AppHeader vẫn giữ Crew và default; BottomNav đã dùng Crew variant nên tái dùng, không đổi routing/IME/insets. Home giữ query 50, dedupe, KPI và first-five thật; hero tĩnh đường BTXM/drone, KPI riêng và task cards sáng. Danh sách giữ debounce/search/filter/pagination.
Asset assets/drone/terrain-hero.jpg: ImageGen built-in, prompt đường BTXM sáng, drone bên phải, vùng tối bên trái, không chữ/logo/UI; 1024×683 JPEG tối ưu. Không dùng mockup toàn màn hình.
Gates UI-01: TypeScript exit 0; focused header/home/tab-stack 22/22 PASS (node --max-old-space-size=256 --test --test-concurrency=1 tests/operator-header-polish.test.cjs tests/operator-home-premium.test.cjs tests/operator-tab-stack.test.cjs); git diff --check exit 0. Review: callbacks/query/dedupe/KPI/order/identity không đổi; shared appearance opt-in, không đổi Crew/Reporter/default. Không sửa API hoặc persistence.
Android Dev Client / emulator-5554 Android 14: Home và Requests mở thật, chuyển tab qua dock, card thật 25324063/c48b2765, header/logo/icon/statusbar và 3 KPI hiển thị. Chụp .cache/operator-terrain-implementation-20261204/ui01-home-411.png, ui01-home-360-font115.png, ui01-requests-411.png, ui01-requests-360-font115.png. Đối chiếu 411/font1.0 và 360/font1.15: ba KPI giữ một hàng, nhãn đủ, metadata task gom phạm vi + số đoạn. Bàn phím/filter sâu sẽ kiểm ở UI-05.
Cảnh báo dev linking multiple NavigationContainers xuất hiện sau density recreation, từng có trước UI-01; root cause NOT_VERIFIED, không sửa routing ngoài scope hoặc coi là production PASS. Không claim Android 9 physical/iOS. Đã khôi phục density560/font1.0.

## UI-02

Detail, decline, work-package và survey-map dùng header contour nâu, warm typography/card/CTA; drone selection và geometry giữ nguyên. Map appearance operator opt-in, vùng chạm control 48dp, icon không phóng lớn; default/Crew không đổi. Không sửa API, eligibility, command payload, journal hoặc callback gửi.
Feedback owner chữ khó đọc: nền primary trong style cục bộ ghi đè disabled palette của Button. Đã bỏ override, dùng disabledBg/disabledText khi khóa và trắng trên cam khi bật; lý do khóa dùng bodyMd căn trái. Regression chứng minh nhập lý do chỉ bật nút, không POST.
Gates: TypeScript heap768 exit0; affected detail/work-package/decline tests 23 PASS, map 15 PASS; command/decline keyboard 36/36 PASS sau sửa contrast. Tái dùng gates còn hiệu lực, không full regression từng nhóm. Scoped diff-check exit0.
Pixel emulator-5554 Android14/Dev Client: detail, work-package, map tại 411/font1.0 và 360/font1.15; decline disabled, nhập lý do/keyboard tại 411 và disabled 360. Không bấm chuẩn bị/gửi, không thay drone hoặc dữ liệu sandbox. Evidence: ui02-detail-{411,360-font115}.png, ui02-work-package-{411,360-font115}.png, ui02-map-{411,360-font115}.png; ui02-decline-before-contrast-411.png, ui02-decline-disabled-411.png, ui02-decline-enabled-keyboard-411.png, ui02-decline-disabled-360-font115.png trong .cache/operator-terrain-implementation-20261204.
Không suy Pixel thành Android9 physical hoặc iOS PASS. NATIVE_ACCEPTANCE_VERIFIED=false.

## UI-04

Sync, Log, Profile và OperatorLocalTasks dùng warm tokens/Roboto, nền kem, header nâu và action warm. Modal thông tin có safe-area, giới hạn chiều cao và vùng cuộn; đóng vẫn qua handler cũ. Không thêm thông báo hoặc API mới. Giữ queue identity, ACK/receipt/purge, local draft/save/back và readback session guards.

Feedback owner panel dữ liệu: hướng dẫn, placeholder, nút dài và thông báo UUID trống lặp cùng nội dung. Rút mô tả còn một câu, nút Tra cứu, placeholder Mã bộ dữ liệu (UUID); chỉ báo sai định dạng sau khi có nội dung. Không đổi điều kiện cho phép đọc. Bỏ override màu disabled. Keyboard Log: KAV ngoài SafeAreaScreen, scrollToEnd chỉ khi trường dataset focus và sau resize/show; cleanup listener khi unmount. Không thay network/persistence.

Gates cuối source UI-04: TypeScript heap768 exit0; 22/22 tests PASS với node --max-old-space-size=256 --test --test-concurrency=1 tests/operator-log-tabs.test.cjs tests/operator-local-detail.test.cjs tests/operator-local-tasks.test.cjs. Trước đó 64/64 Log/wave1/UI05 PASS; tái dùng phần không thay đổi. Scoped diff-check exit0; quét MaterialIcons/UD06 không match icon cấm hoặc tiền trong runtime UI. Self-review diff: chỉ presentation, keyboard và assertions UI; không payload/handler mutation mới.

Pixel Android14/Dev Client: Sync queue trống, Profile/modal tại 411/font1 và 360/font1.15; Log tab/advanced và keyboard360; modal/keyboard kiểm thêm320/font1.3. Evidence .cache/operator-terrain-implementation-20261204: ui04-sync-{411,360-font115}.png, ui04-profile-{411,360-font115}.png, ui04-profile-info-{411,360-font115}.png, ui04-log-411.png, ui04-log-commands-360-font115.png, ui04-dataset-lookup-final-360-font115.png, ui04-log-keyboard-{before,after}-360-font115.png; ui05-log-keyboard-320-font130.png, ui05-profile-info-320-font130.png. So sánh với baseline11–15 đã giữ trong thư mục concept.

OperatorLocalTasks: SOURCE_BASED + LOGIC_TESTED (local-detail/local-tasks); chưa chuyển app sang offline/login gate để mở runtime, không logout/tạo pending. Không coi empty queue là pipeline đồng bộ PASS. Full regression cuối đang chạy một lượt tuần tự, đã thấy failures ngoài scope Crew/Login; không sửa hoặc che các assertion đó. NATIVE_ACCEPTANCE_VERIFIED=false.

## UI-03

Upload, tệp local, date/time, recovery/readback và video viewer dùng warm tokens/Roboto, header contour nâu, nội dung kem. Owner chốt: bản đồ và làm mới video cam/trắng; hai ô lần nộp và mở video nền sáng, viền nhẹ. Disabled palette không bị style cục bộ ghi đè. Giữ nguyên callback, selection, hash/upload/journal/lease/orientation và mọi điều kiện gửi.

Gates: TypeScript heap768 exit0. Viewer/local-files/log affected 21/21 PASS (gồm 11 bài package45 được import); recording-time/video-playback/upload-draft 32/32 PASS. Log assertion cập nhật riêng ở UI-04 vì header chuyển vào SafeAreaScreen, không thay business assertions. Scoped diff-check exit0; không thêm icon package hoặc secret. Full regression dành checkpoint cuối.

Pixel Android14 Dev Client: upload fixture 6473d02f tại 411/font1 và 360/font1.15, mở/đóng date picker bằng CANCEL, mở tệp đã lưu rỗng, scroll đến lý do khóa và CTA. Drone không chọn, không POST. Dataset 25324063 mở thật, clip fixture 2 giây có native controls/duration00:02, bấm Play và đọc position00:02. Không suy ra playback video 4K/Android9 hoặc toàn pipeline. Fullscreen/Back còn kiểm ở final; một lần Fast Refresh làm mất modal nên chưa coi lần đó là PASS.

Evidence trong .cache/operator-terrain-implementation-20261204: ui03-upload-411.png, ui03-upload-requirement-411.png, ui03-upload-360-font115.png, ui03-upload-requirement-360-font115.png, ui03-video-actions-final-411.png, ui03-viewer-ready-411.png. Trạng thái chuẩn bị/đang upload/chờ verify/retry thiếu fixture runtime thích hợp: SOURCE_BASED + LOGIC_TESTED, không dựng upload giả hoặc gửi clip lớn. NATIVE_ACCEPTANCE_VERIFIED=false.
