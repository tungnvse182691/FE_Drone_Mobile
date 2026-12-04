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
