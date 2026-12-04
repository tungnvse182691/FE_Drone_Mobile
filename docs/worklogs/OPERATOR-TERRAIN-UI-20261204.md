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

OperatorLocalTasks: SOURCE_BASED + LOGIC_TESTED (local-detail/local-tasks); chưa chuyển app sang offline/login gate để mở runtime, không logout/tạo pending. Không coi empty queue là pipeline đồng bộ PASS. Full regression cuối chạy một lượt tuần tự; kết quả và phần test Operator cập nhật sau lượt chạy được ghi tại UI-05 bên dưới. Không sửa hoặc che failures Crew/Login ngoài scope. NATIVE_ACCEPTANCE_VERIFIED=false.

## UI-03

Upload, tệp local, date/time, recovery/readback và video viewer dùng warm tokens/Roboto, header contour nâu, nội dung kem. Owner chốt: bản đồ và làm mới video cam/trắng; hai ô lần nộp và mở video nền sáng, viền nhẹ. Disabled palette không bị style cục bộ ghi đè. Giữ nguyên callback, selection, hash/upload/journal/lease/orientation và mọi điều kiện gửi.

Gates: TypeScript heap768 exit0. Viewer/local-files/log affected 21/21 PASS (gồm 11 bài package45 được import); recording-time/video-playback/upload-draft 32/32 PASS. Log assertion cập nhật riêng ở UI-04 vì header chuyển vào SafeAreaScreen, không thay business assertions. Scoped diff-check exit0; không thêm icon package hoặc secret. Full regression dành checkpoint cuối.

Pixel Android14 Dev Client: upload fixture 6473d02f tại 411/font1 và 360/font1.15, mở/đóng date picker bằng CANCEL, mở tệp đã lưu rỗng, scroll đến lý do khóa và CTA. Drone không chọn, không POST. Dataset 25324063 mở thật, clip fixture 2 giây có native controls/duration00:02, bấm Play và đọc position00:02. Không suy ra playback video 4K/Android9 hoặc toàn pipeline. Fullscreen/Back còn kiểm ở final; một lần Fast Refresh làm mất modal nên chưa coi lần đó là PASS.

Evidence trong .cache/operator-terrain-implementation-20261204: ui03-upload-411.png, ui03-upload-requirement-411.png, ui03-upload-360-font115.png, ui03-upload-requirement-360-font115.png, ui03-video-actions-final-411.png, ui03-viewer-ready-411.png. Trạng thái chuẩn bị/đang upload/chờ verify/retry thiếu fixture runtime thích hợp: SOURCE_BASED + LOGIC_TESTED, không dựng upload giả hoặc gửi clip lớn. NATIVE_ACCEPTANCE_VERIFIED=false.


## UI-05 — checkpoint nghiệm thu cuối

Self-review tại source HEAD 2ee5c67, main; không sửa runtime source sau gates TypeScript/UI-04. UI-05 cập nhật regression harness/assertions và tổng hợp nghiệm thu; không claim mọi trạng thái runtime đã PASS.

### Mapping 10 route và 17 demo

| Route | Demo | Trạng thái triển khai và kiểm chứng |
|---|---|---|
| /(drone)/home | 01 | Terrain hero/KPI/card, runtime 411/font1.0, 360/font1.15 và 320/font1.3. |
| /(drone)/requests | 02 | Runtime danh sách hai cấu hình chính; filter/search/keyboard thêm 430/font1.0. |
| /(drone)/request-detail | 03, 12, 13, 15 | Runtime detail, dataset/video thật; command PREPARED chỉ SOURCE_BASED + LOGIC_TESTED. |
| /(drone)/request-decline | 04 | Runtime disabled/enabled sau nhập lý do, keyboard; không dispatch. |
| /(drone)/work-package | 05 | Runtime hai cấu hình chính; giữ dữ liệu/geometry/version. |
| /(drone)/survey-map | 06 | Runtime hai cấu hình chính; control 48dp, không đổi engine/geometry. |
| /(drone)/upload | 07, 08, 16, 17 | Runtime form/picker ngày cancel/local files rỗng. Recovery DATASET_UNKNOWN, copying và VERIFY_PENDING: SOURCE_BASED + LOGIC_TESTED, không có fixture runtime thích hợp. |
| /(drone)/sync | 09 | Runtime empty queue; không suy ra retry/resume hoặc pipeline PASS. |
| /(drone)/log | 10, 15 | Runtime tabs/advanced/keyboard; readback/session isolation có logic tests. Không tạo journal để dựng trạng thái PREPARED. |
| /(drone)/profile | 11, 14 | Runtime profile/modal, safe-area và Back; Auth đổi mật khẩu giữ nguyên ngoài scope. |

Toàn bộ 17 demo đã được áp dụng vào presentation source; runtime có giới hạn ở từng hàng. Demo 08/15/16/17 chưa được nghiệm thu trạng thái thật trên Android. OperatorLocalTasks vẫn SOURCE_BASED + LOGIC_TESTED, chưa chuyển phiên sang offline để nghiệm thu. Không tạo route Notifications/drone registry ngoài hệ thống.

### Evidence runtime bổ sung

Tất cả nằm trong `.cache/operator-terrain-implementation-20261204/`, không stage Git. Giữ baseline và 17 demo đã duyệt ở thư mục concept.

- Hai cấu hình chính: `ui01-home-411.png` / `ui01-home-360-font115.png`; `ui01-requests-411.png` / `ui01-requests-360-font115.png`; các cặp detail/work-package/map/upload/sync/profile ghi trong UI01–04.
- Phản hồi chữ rải rác: `ui05-dataset-lookup-final-411.png`, đối chiếu ảnh owner và `ui04-dataset-lookup-final-360-font115.png`. Root cause là mô tả/placeholder/hướng dẫn UUID lặp và CTA dài; UI04 đã gom lại, không sửa authority/readback.
- 320dp/fontScale1.3: `ui05-home-320-font130.png`, `ui05-log-keyboard-320-font130.png`, `ui05-profile-info-320-font130.png`. Home giữ 3 KPI, keyboard không che input/CTA, modal có thể đóng bằng Android Back. Header Log cho phép avatar wrap khi thiếu chỗ.
- 430dp/fontScale1.0: `ui05-requests-filter-430.png`, `ui05-search-keyboard-430.png`; lọc Đang thực hiện và search fixture 6473d02f giữ navigation/read-only.
- `ui05-video-fullscreen-430.png`: video fixture 2 giây mở fullscreen và Android Back quay đúng detail, dock trở lại. Không chứng minh video 4K, landscape trên máy thật hoặc throughput.
- Thiết bị cuối đã khôi phục density560/fontScale1.0 (~411dp). Chỉ emulator-5554 Android14/Dev Client; không thao tác OPPO hoặc iPhone.

### Quality gates và failures còn lại

- TypeScript `node --max-old-space-size=768 node_modules/typescript/bin/tsc --noEmit`: exit0 sau runtime source cuối (tái dùng UI04, source không đổi).
- Một lượt full regression: `NODE_OPTIONS=--max-old-space-size=384 node --test --test-concurrency=1 --test-reporter=tap tests/*.test.cjs`, output `final-regression.tap`: **2638 tests, 2605 PASS / 33 FAIL**, exit1. Không chạy full lần nữa.
- 28 failures Operator được truy nguyên: H01C thiếu warm token exports/useCallback/Platform trong harness; package6 có stub legacy token che real tokens; UI06 giữ màu navy/vàng/border cũ và đòi override màu CTA disabled. Đã cập nhật harness dùng tokens thật và UI assertions đúng thiết kế, giữ nguyên assertions quyền/session/GET/no-dispatch/journal/replay/double-submit.
- Chạy focused sau thay test: `node --max-old-space-size=384 --test --test-concurrency=1 tests/h01c.test.cjs tests/operator-ui06-crew.test.cjs tests/package6-drone-journal.test.cjs tests/operator-ui05.test.cjs`, output `ui05-affected.tap`: **100/100 PASS**, exit0 (gồm tests phụ thuộc được import). Không sửa shared helper WIP.
- Năm failures ngoài scope trong full run giữ nguyên: `tests/crew-offline-field.test.cjs:221` kiểm lowercase trong khi UI có `Chưa gửi tới máy chủ.`; `tests/fix01-ui.test.cjs:35` còn assertion logo64; `tests/t02.test.cjs:110,119,124` ba ca login recovery/mustChangePassword/403: harness resolve CinematicLoginField thành `.ts` trong khi component WIP là `.tsx` (ENOENT). Không sửa Crew/Login hoặc gọi full regression PASS.
- UI04 focused local/log 22/22 và gates UI01–03 còn hiệu lực. Scoped diff-check exit0; runtime icon/UD06 scan không match bộ icon cấm/tiền. Không thêm dependency, native config, API mutation hoặc secret.

### Giới hạn, storage và Git

Cảnh báo dev linking nhiều NavigationContainers sau density recreation đã thấy trước UI01: root cause NOT_VERIFIED; không sửa routing ngoài scope, không suy thành production PASS. Không đo root cause chuẩn bị video 17 phút trong task UI. Không có Android9 physical, iOS hoặc native production acceptance. **NATIVE_ACCEPTANCE_VERIFIED=false**.

Dọn đúng 4 ảnh trung gian do task tạo, không còn cần dùng: `ui03-actions-orange-411.png`, `ui04-dataset-lookup-compact-360-font115.png`, `ui04-log-lookup-360-font115.png`, `ui05-home-430.png` (ảnh Refreshing overlay). Thu hồi **3,070,592 B**; còn38 PNG tổng22,223,880 B phục vụ before/after/responsive. Giữ TAP hai lượt (full và focused) để truy vết kết quả, không commit .cache. Không xóa baseline, demo, WIP, APK, DB, journal, media, build cache hoặc dữ liệu owner.

Tài nguyên đầu→cuối gần checkpoint: C15,555,723,264→6,144,036,864 B (~14.49→5.72GiB); D41,750,458,368→41,720,242,176 B (~38.88→38.86GiB); RAM2,580,504→865,900KiB (~2.46→0.83GiB). Đây là số liệu toàn máy, không tự quy mức giảm C cho task. Không build/native, không dừng Docker/Metro hoặc can thiệp tiến trình owner.

Commit nhóm: UI01 `6cf2f4b`, UI02 `4faaca2`, UI03 `2fb9c94`, UI04 `2ee5c67`; UI05 là commit chứa mục này và bốn test liên quan. Trước UI05 ahead19/behind0 so với origin/main đã fetch đầu task. WIP Auth, shared harness, Login tests, Knowledge Space và untracked cũ được bảo toàn, không stage. Không push.

Trạng thái read-only cuối: Docker API develop-3886427, SQL và Mailpit healthy; MinIO running. Metro8081 trả `packager-status:running` HTTP200. Pixel density560/fontScale1.0 đã xác nhận qua ADB; không đổi cấu hình thiết bị thật.

### Owner feedback — tăng chữ hai CTA chi tiết nhiệm vụ

IMPLEMENT_AND_SELF_REVIEW từ HEAD `4eca42c`: hai nhãn “Gửi dữ liệu khảo sát” và “Bản đồ và gói công việc” dùng mặc định Button 14sp/20dp nên nhỏ trong ảnh owner. Áp dụng local `actionButtonText` với warm `typography.titleMd` (Roboto Medium 16sp/24dp), giữ màu trắng/cam, MaterialIcons, minHeight48 và toàn bộ handler/guard/API. Không đổi shared Button hoặc các màn khác.

- TypeScript: `node --max-old-space-size=768 node_modules/typescript/bin/tsc --noEmit`, exit0.
- Focused: `node --max-old-space-size=384 --test --test-concurrency=1 tests/operator-detail-focus.test.cjs tests/operator-ui06-crew.test.cjs`, **39/39 PASS**, exit0. Không tạo test chỉ lặp giá trị style; không chạy lại full regression, kết quả/5 failures ngoài scope ghi ở UI05 còn nguyên.
- Android14 Dev Client emulator-5554: hai CTA vừa một dòng ở411dp/font1.0 và320dp/font1.3, chữ/icon không cắt, vùng chạm >=48dp. Compact dùng task6473d02f trạng thái Đã nhận; chỉ đọc/navigation, không dispatch upload. Khôi phục density560/font1.0 sau kiểm. Không thao tác OPPO/iPhone.
- Evidence giữ trong `.cache/operator-terrain-implementation-20261204/`: `detail-cta-before-411.png`, `detail-cta-after-411.png`, `detail-cta-after-320-font130.png`. Ba ảnh cần cho before/after và màn nhỏ, không stage. Không xóa artifact cũ hoặc tạo build/cache lớn.
- Cảnh báo dev linking nhiều NavigationContainers tái hiện khi density recreation; đã ghi ở UI05, nguyên nhân vẫn NOT_VERIFIED và không thuộc thay đổi typography này.
- Storage trước→sau: C10,907,058,176→10,803,326,976 B (~10.16→10.06GiB); D41,719,885,824→41,718,198,272 B (~38.85GiB). Đây là số liệu toàn máy. Không build, dependency, Docker mutation hoặc thay endpoint. WIP cũ bảo toàn; chỉ commit source và worklog trong phạm vi, không push. **NATIVE_ACCEPTANCE_VERIFIED=false**.
