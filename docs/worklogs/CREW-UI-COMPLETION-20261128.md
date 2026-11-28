# Crew UI/UX — checkpoint 28/11/2026

Mode: IMPLEMENT_AND_SELF_REVIEW. Authority: owner task ROADGUARD-CREW-FULL-UI-UX-COMPLETION (attachment d198ddda-7e4c-42f0-b2b3-89a305116ee5), tiếp theo ROADGUARD-CREW-UI-COMPLETION-RESUME và CREW-SYNC-AND-PROFILE-REDESIGN (attachment 52287d31-49d3-4917-9714-a58cf31f0fd9). Một checklist duy nhất; không phải nghiệm thu hoàn tất.

**Trạng thái hiện hành:** xem mục “Resume — bundle mới và redesign đã kiểm” cuối file. Các mục baseline/coverage bên dưới giữ lại để truy vết giai đoạn trước resume; kết luận Metro blocked, Sync/Profile KEEP và chưa có after-source đã được thay thế bởi evidence mới.

## Baseline và phạm vi

- FE main `e7b81e3c9b22553a9831cea3e44cd06fe2438ec0`; origin/main sau fetch `f568a5de9da37cace859eff950336a25f612615b`; một commit local có sẵn. Không switch/reset/stash/push.
- Tracked WIP đầu task: `_layout.tsx`, `tasks.tsx`, `BottomNav.tsx`, `crew-taste-tasks-presentation.test.cjs`: hai sửa Home từ chính task trước. Không có tracked WIP Sync tại preflight; bảo toàn mọi untracked/build/DB/log và artifact Antigravity.
- BE read-only SHA `b5c9091a73437e43553d86d139c5260533a5f640`. Docker sandbox API 18181/18543, Mailpit18126, Minio19101 đang chạy. Không mutation fixture.
- Emulator duy nhất Pixel_6_Pro / emulator-5554 / Android14 / 1440×3120 / density560. C free7.09GB, D free6.97GB.
- Installed com.hoanghai.roadguard v1.0.0 DEBUGGABLE; `cmd package resolve-activity .../expo.modules.devlauncher.launcher.DevLauncherActivity`: **No activity found**; Metro list_devices: `[]`. Turn trước Metro offline8081 + development-client deep link không tải bundle. Không build/thay APK. Runtime hiện tại chỉ chứng minh UI APK đang cài, chưa chứng minh source mới.
- Evidence local: `%TEMP%/RoadGuard-Crew-UI-20261128/`. Không upload dữ liệu/source ra dịch vụ ngoài.
- Áp dụng Product Design screenshot-first; Pro Max search touch feedback (RN0.86 advisory, đối chiếu RN0.88 source); Expo/native/design system: tokens hiện có, Android48dp, safe area/keyboard; Vercel: transform/opacity, không animate layout hay trì hoãn handler.

## Kế hoạch và inventory

Quan sát → quyết định → sửa UI tối thiểu → targeted/typecheck → đối chiếu source/handler → Android bundle mới nếu khả dụng → commit từng nhóm đủ gate. Cuối task full regression hiện hành. Không commit code khi gate Android bắt buộc chưa đạt.

15 screen routes + 1 layout. Trạng thái dưới đây được cập nhật theo evidence, không suy runtime từ source.

| Nhóm | Route/component và đường vào | Trực tiếp | Quyết định / verification | Evidence / việc còn lại |
|---|---|---|---|---|
| C01 | home — tab Trang chủ; HomeTaskPressable, CrewInboxState | Có | KEEP bố cục; POLISH / SOURCE_FIXED hai sửa trước | c01-home-before.png; terminal pagination, active contrast, load-more feedback cần bundle mới |
| C02 | tasks — tab Công việc; filters modal, search, segments, cards | Có | POLISH / SOURCE_FIXED | active/completed/other-empty, NORMAL/FT filter, search bàn phím, paging; chỉ đổi tiêu đề hạn quá khứ thành “Hạn đã qua” trong done/other, giữ grouping/order/filter/API. c02-search-keyboard.png, c02-completed-heading-before.png |
| C02 | receiving — quick action Home | Có | KEEP | project/list, yêu cầu đã đóng/chi tiết, trợ giúp; không ACK/nhận việc |
| C03 | wo-detail — TaskFacts/RepairFacts, safety/review | Có | KEEP bố cục chi tiết | FIELD đã gửi/cần bổ sung; NORMAL submitted; FT InProgress; vị trí/lịch sử/metadata/safety entry. c03-field-detail.png |
| C03 | field-review — số đo/vị trí/ảnh/preview/dialog | Có | KEEP | FIELD submitted và bản lưu FT hiện có; mở số đo và ngưỡng chính sách. Không nhập/save/camera/submit; rời qua avatar vì Back có thể lưu |
| C04 | progress — NormalRepairPanel | Có | KEEP | NORMAL chưa bắt đầu, 0 counts, 4 mốc và disclosure; FT progress. c04-normal-progress.png, c05-ft-progress.png |
| C04 | complete — NormalRepairPanel từ wo-detail.tsx | Có | POLISH / SOURCE_FIXED | Hai khối sau thi công sát nhau: marginBottom 4 → spacing.md (16dp), giữ CTA/guard/content. c04-complete-before.png |
| C04/C05 | repair-correction | Có | KEEP | trạng thái chưa có attempt/history, disclosure kỹ thuật; không tạo bổ sung |
| C05 | FastTrackEligibility/MeasurementGuide/RepairFacts/ReviewRequest/Safety* | Có một phần | KEEP các trạng thái đã mở; phần giao dịch SOURCE_REVIEWED | FT filter 16 items, nhiệm vụ đang chạy → progress → bản lưu số đo hiện có → mở chi tiết ngưỡng. Không đánh giá/start/check eligibility mutation. Không tính thêm route |
| C06 | viewfinder — camera/permission | Không | BLOCKED / SOURCE_REVIEWED | Caller field-review.tsx:355–364 lưu số đo trước điều hướng; wo-detail.tsx luồng AFTER tạo/lưu claim trước camera. Không có entry chỉ đọc an toàn trên fixture hiện tại; không bypass bằng params giả |
| C06 | report-defect | Có | KEEP | mở từ hồ sơ NORMAL hoàn thành; thông tin giao việc, hồ sơ liên kết, 1 ảnh AFTER/preview/đóng; không submit |
| C07 | sync — OfflinePanel/LocalDraftPanel/LegacyRecovery | Có | KEEP | lịch sử 7 confirmed/1 waiting/1 needs-help, downloaded 7, technical, 6 bản lưu; mở bản lưu phiên cũ đã gửi. c07-sync-top.png, c07-historical-draft-view.png. Không replay/send/reconcile/download mới |
| C08 | handover — CrewHandoverPanel | Có | KEEP overview; BLOCKED nhánh bàn phím | Gửi/nhận, project picker, batch hiện có, advanced; focus Mã dự án gây ANR. Không keys/package/import/search có preflight tạo public card. c08-handover-receive.png, c08-handover-keyboard-anr.png |
| C09 | profile — tab/header avatar | Có | POLISH / SOURCE_FIXED | info/help, đổi mật khẩu (chỉ xem), liên kết Sync, nút logout. Thêm native confirmation, giữ handler gốc; cancel/dismiss không logout trong test. c09-password-view.png |
| C10 | task-map | Có | KEEP | chi tiết NORMAL → vị trí/lịch sử → bản đồ; Tuyến/Đoạn 1/back. Geometry hiện, fixture thiếu điểm hư hại; không suy root cause tiles. c10-map-empty.png |
| C10 | navigation — wo-detail chỉ đường | Không | BLOCKED / SOURCE_REVIEWED | CTA cần fresh.coordinates, các fixture đã mở thiếu tọa độ; không giả tọa độ/deep link. Source có sheet kéo spring native-driver; chưa xử lý Reduce Motion, chưa sửa khi không thể nghiệm thu |
| C10 | _layout, AppHeader, BottomNav, SafeAreaScreen, Button/InputField/Chip/Toast | Có một phần | KEEP; POLISH dock / SOURCE_FIXED | Crew opt-in brandGold cho active, shared default không đổi; Button opt-in pressedStyle. CrewMotion hiện có ripple/scale/fade, theo Reduce Motion; không thêm animation trang trí |

## Verification và checkpoint

Chưa có commit mới/stage/push. Android source mới: BLOCKED_DEV_CLIENT, không coi APK cũ là after screenshot. Owner task mục 23 và skills/code-review/SKILL.md yêu cầu Android bundle mới trước commit; chưa đạt gate nên giữ diff để review.

### Coverage chốt

- 15 screen routes + 1 layout; trực tiếp mở 13/15 routes, thêm màn đổi mật khẩu dùng chung (không cộng vào 15). Không tuyên bố đã chạy mọi state/CTA.
- Phân loại screen route: KEEP 9; POLISH 4 (home/tasks/complete/profile); REDESIGN 0; BLOCKED chưa đánh giá trọn UI 2 (viewfinder/navigation). Handover nằm trong KEEP 9 đối với overview, có nhánh keyboard BLOCKED; tổng 3 route có blocker truy cập/tương tác.
- SOURCE_REVIEWED 15/15; trong đó chỉ source 2/15. SOURCE_FIXED chưa nghiệm thu Android: 4 màn + layout dock. Code complete được sửa tại component trong wo-detail.tsx. Không có màn sửa đã được ANDROID_E2E_VERIFIED bằng source mới.
- Các nhánh cần giao dịch (nhận/start/submit/upload/new draft/replay/keys/package/import/logout) không chạy; không phải PASS hoặc fixture mới.
- Giữ logo/font/palette, navy greeting, CTA và vị trí nút, cấu trúc cards, NORMAL/FT steps, Sync/recovery status. Không có lý do thực tế để redesign toàn màn.

### Kiểm chứng diff cuối

- `npm run typecheck`: PASS exit 0 sau sửa production cuối và lần chốt sau thay test harness (session 66914).
- Targeted Home/navigation/Button/profile: PASS 81/81; targeted tasks/detail/repair: PASS 13/13.
- Full regression lần đầu: `node --test --test-concurrency=4 tests/*.test.cjs` → 2415/2421 PASS, 6 FAIL cùng lỗi test harness `t05b.test.cjs` chưa cung cấp import design-tokens mới của Crew layout.
- Đã sửa đúng dependency map của harness bằng loader tokens thật; không sửa production thêm, không thay/bỏ assertion navigation/nghiệp vụ. `node --test tests/t05b.test.cjs` → PASS 71/71.
- Full regression chốt: `node --test --test-concurrency=4 tests/*.test.cjs` → **PASS 2421/2421**, fail 0, skipped 0, exit 0, duration 277236.3331ms (session 90929). Log `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/full-regression-verified.txt`. Windows/Node, FE HEAD như baseline + diff 10 tracked files; LOGIC_TESTED, không phải HTTP/native/Android acceptance.
- `git diff --check`: PASS exit 0. Quét runtime UI app/src: không thấy Ionicons hoặc nội dung tiền/định mức mới; match auth/Bearer thuộc code/comment có sẵn, không có secret mới trong diff.
- Self-review: thay đổi chỉ presentation/styles/native confirmation trước handler có sẵn. Không đổi API/service/route identity/guard/body/version/idempotency/auth store/policy/offline/security/native config/token. Shared Button/BottomNav chỉ thêm prop opt-in, role khác giữ default.
- Expo Doctor: NOT_RUN, không có executable local; không cài/download tooling chỉ để kiểm UI.
- Snapshot Android chỉ là baseline APK đang cài. Sau lần Home tải thêm, đã kiểm lại fresh hierarchy/screenshot: RoadGuard foreground, Home render bình thường; không suy crash từ hierarchy transient trống.

### Motion và giới hạn

- Cải thiện mới: màu nền pressed của Tải thêm không bị caller style che; loading/disabled và handler cũ giữ nguyên, không delay thao tác.
- Giữ CrewPressable ripple + scale 100/180ms và CrewContentTransition opacity/translate 280ms hiện có; source xử lý Reduce Motion và cleanup. Không cài thêm thư viện, không animate layout hoặc thêm stagger hàng loạt.
- Expand/collapse hiện có được kiểm các disclosure an toàn; chưa có bằng chứng cần thêm animation trên mọi panel. Sheet navigation chưa có Reduce Motion là nhận định từ source, runtime bị thiếu tọa độ chặn.
- P1 runtime baseline: Handover focus Mã dự án gây ANR; stack Fabric focus search/InputMethodManager, chưa chứng minh root cause JS. Không sửa native/dependency/keyboard theo phỏng đoán; cần môi trường bundle có thể debug để tiếp tục và nghiệm thu.

### Evidence local và git

- Thư mục ảnh/log: `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/`; không truyền ra ngoài. Tất cả ảnh là baseline, không có after-source.
- `c05-ft-measurements-form.png` thực tế là Profile sau khi điều hướng avatar, không dùng làm proof form; FT form được quan sát trực tiếp qua hierarchy nhưng không lưu đúng screenshot đó.
- `main`, HEAD `e7b81e3c9b22553a9831cea3e44cd06fe2438ec0`; origin/main `f568a5de9da37cace859eff950336a25f612615b`, ahead 1/behind 0 là commit có sẵn. Commit mới 0, push NO. Bảo toàn tracked WIP ban đầu và mọi artifact/untracked không thuộc task.
- Working tree chốt: 6 source UI + 4 test files modified, checklist này untracked; không stage file nào. Kiểm allowlist 10 tracked paths và quét added lines cho secret/URL/contract/native acceptance flag: PASS, 0 match nhạy cảm. Các artifact untracked có sẵn không thay đổi/xóa.

### Evidence thực thi chi tiết

- C02 receiving: đã mở danh sách, chi tiết yêu cầu đã đóng, accordion trợ giúp/cập nhật dự án; không ACK. C02 tasks: đã mở phân đoạn hoàn thành (4 nhiệm vụ), giữ card và phân cấp hiện có.
- C03 FIELD: đã mở chi tiết MEASURE_ONLY và hồ sơ đã nộp/cần bổ sung/lần 2; xem số đo, ảnh và dialog metadata; không sửa/nộp. Evidence `c03-field-detail.png`.
- C06 report-defect: mở từ hồ sơ liên quan của nhiệm vụ NORMAL hoàn thành; thông tin giao việc ban đầu, tọa độ không có, ảnh liên kết đến hồ sơ đã nộp. KEEP.
- C07 sync: đã cuộn hết workspace, mở lịch sử, downloaded snapshots, technical disclosure, xem thêm toàn bộ 6 bản lưu cục bộ. Không gửi/đối soát/replay/tải dữ liệu mới. KEEP hierarchy và trạng thái trung thực. Evidence `c07-sync-top.png`.
- C08 handover: đã mở Gửi hồ sơ, project picker, chọn signed batch có sẵn (local state), mở hỗ trợ nâng cao. Focus ô Mã dự án gây ANR; Wait không hồi phục, Android lặp dialog, Close app rồi launch lại; session Crew còn nguyên. Evidence `c08-handover-keyboard-anr.png`. `dumpsys activity lastanr`: input dispatch timeout 5005ms; latest `data_app_anr` main stack: FabricUIManagerBinding.findNextFocusableElement → ReactScrollView.focusSearch → TextView.hasEditorInFocusSearchDirection → InputMethodManager. Chưa chứng minh root cause JS; không sửa suy đoán/native/dependency. Keyboard branch BLOCKED, không lặp repro.
- C09 profile: đã mở thông tin cá nhân, trợ giúp, đóng bằng OK. KEEP layout. POLISH/SOURCE_FIXED thêm xác nhận native trước logout; handler logout/navigation gốc giữ nguyên. Cancel/dismiss không logout. Không logout trên thiết bị.
- C10 task-map: mở từ chi tiết NORMAL → Vị trí và lịch sử → Mở bản đồ. Đổi Tuyến sang Đoạn 1, back hoạt động. Geometry tuyến hiện trên nền xanh; fixture thiếu điểm hư hại. Chưa chứng minh nguyên nhân nền tiles. Evidence `c10-map-empty.png` (tên file lịch sử, ảnh thực có geometry).
- Targeted command: `node --test tests/crew-taste-tasks-presentation.test.cjs tests/crew-nav01.test.cjs tests/bottom-nav-router-lifecycle.test.cjs tests/crew-c2-home-layout.test.cjs tests/crew-home-motion.test.cjs tests/crew-home-task-press.test.cjs tests/button-loading-label.test.cjs tests/dot-b-sync-profile.test.cjs` → PASS 81/81. Chỉ LOGIC_TESTED, không Android acceptance.

## Resume — bundle mới và redesign đã kiểm (28/11/2026)

### Authority, runtime và bảo toàn dữ liệu

- Owner cho phép triển khai trực tiếp redesign Sync/Profile, thêm route trình bày Crew, không cần mockup/HTML; yêu cầu mới nhất chia thống kê Profile thành các ô riêng. Áp dụng cùng scope và cấm thay đổi nghiệp vụ/security/native config/BE/Web/dependency.
- Baseline FE main `e7b81e3c9b22553a9831cea3e44cd06fe2438ec0`; fetch origin/main trước commit vẫn `f568a5de9da37cace859eff950336a25f612615b`. Tracked WIP thuộc task đã được bảo toàn; không switch/reset/clean/stash/push.
- Nguyên nhân không nhận bundle: APK QA đang cài không có DevLauncherActivity. APK Dev Client đã có tại `android/app/build/outputs/apk/debug/app-debug.apk`, cùng package `com.hoanghai.roadguard`, version và certificate; đã kiểm khả năng update tại chỗ rồi `adb install -r` → Success. Không build/uninstall/pm clear.
- SHA256 baseline APK `0e83a36990a48c8249af21b0d56ab7462b9e3a326994c578079a9942f4b861cd`; Dev APK `db268b880621935de000f77616365c61678221efc03811deb2bf80b5a522a5c3`; certificate `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`. Rollback giữ tại `%TEMP%/RoadGuard-Crew-UI-20261128/installed-baseline.apk`.
- Đối chiếu hash 134 DB/files/preferences ngay trước/sau cài APK: không đổi. Đăng nhập, draft, journal, media và keys không bị xóa. Không suy toàn bộ lifecycle crypto đã được nghiệm thu từ kiểm tra này.
- Metro PID38284/session76548, port8081; API `127.0.0.1:18181` khớp durable session; ADB reverse 8081 và18181. Dev URL `exp+roadguard://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081`. Bundle mới và Fast Refresh được xác minh bằng thay đổi eyebrow Profile hiển thị thực tế.
- Pixel_6_Pro/emulator-5554/Android14/1440×3120/density560. Kiểm font115% và Reduce Motion; đã trả font_scale=1.0, animator_duration_scale=null, transition/window_animation_scale=1.0. Activity recreation có warning linking/LogBox được đóng; không tuyên bố đã sửa warning đó.

### UI đã triển khai và tự review

- Home giữ bố cục: terminal pagination dùng vùng “Đã tải hết nhiệm vụ” để không kéo card lên; đo top card y2126 trước/sau, tải50→82 nhiệm vụ. Crew dock dùng brandGold sẵn có, mặc định các role khác không đổi. Button thêm pressedStyle opt-in, loading/disabled/handler giữ nguyên.
- Công việc: tiêu đề nhóm deadline đã qua ở done/other là “Hạn đã qua”; active vẫn “Quá hạn”. Không đổi grouping/order/filter/API.
- Complete: khoảng cách hai khối sau thi công4→16dp. Đối chiếu cùng fixture `ebcdca88-ce04-40e9-80b5-be23e1286a13`, cùng disclosure mở: đáy khối đầu~1680, đầu khối kế tiếp1695→1737px; gap tăng đúng12dp ở density3.5. CTA/content/guards giữ nguyên.
- Camera: StatusBar sáng chỉ khi camera tối đang focus; màn permission/light và khi rời camera dùng trạng thái hiện có. Sửa duplicate sibling keys facts/offline bằng prefix riêng, vẫn giữ identity/reset theo session/project/task.
- Sync chính trở thành overview; route `/(crew)/sync-details` whitelist queue/downloads/drafts/device/legacy, fallback queue. Các reader/guard/handler hiện có được tái sử dụng. Dock/back/scroll và expansion khi quay lại đã kiểm.
- Bản tải được nhóm trình bày theo nhiệm vụ; giữ cả5 records/4groups, từng version/timestamp/status/action và instruction khác biệt. Hướng dẫn trùng được trình bày một lần mỗi nhóm; không deduplicate dữ liệu hay tự chọn version hiệu lực.
- Hồ sơ trên máy: tiêu đề phân biệt đo kiểm/sửa chữa; mã kỹ thuật đầy đủ ở cấp phụ/selectable; vẫn mở từng version. Thêm preview chỉ đọc đúng id/generation từ local_draft, decode bằng helper hiện có, guard actor/environment/project/task/scope/session trước/sau await. Chỉ render số đo và metadata ảnh; không đọc URI/bytes, restore hoặc ghi DB; phân biệt bản lưu gốc với kết quả đồng bộ hiện hành. Kiểm cả version cũ7.58cm/0ảnh và bản sửa chữa3.5cm/1BEFORE đã xác minh.
- Profile: khối tài khoản vàng nhạt, avatar64, settings chia nhóm; giữ tất cả mục và handler. Logout xác nhận native; chỉ Hủy khi kiểm Android. Theo yêu cầu mới nhất, ba ô Hoàn thành/Chưa hoàn thành/Đã tải có nền riêng, ô đầu vàng nhạt, số căn đầu hàng khi nhãn wrap115%; giữ phép tính và chú thích chỉ tính nhiệm vụ đã tải.
- Motion dùng CrewPressable ripple/scale và CrewContentTransition hiện có, Reduce Motion; navigation dùng Stack hiện có. Loading/refresh/pressed không trì hoãn handler. Preview Modal animationType=none; không thêm thư viện hoặc animation trang trí.
- Tự đọc toàn bộ production/test diff, exact-generation reader/caller và route. Không sửa API/body/version/idempotency/auth/offline recovery/security gate/tokens/role khác. Test harness được cập nhật theo import/props/section thật, không bỏ assertion để che lỗi.

### Android thực, ANR và coverage còn thiếu

- Home/tasks/complete/Profile/dock chạy bundle mới; Profile kiểm refresh, thông tin/trợ giúp đóng, đổi mật khẩu xem/back, liên kết Sync, appearance và logout Hủy. Thống kê kiểm cỡ chữ1.0 và1.15.
- Sync kiểm overview0chờ/0cần xử lý/2xác nhận; queue, mọi bản tải và version, draft preview, cảnh báo thiết bị/native gate, đọc lại journal và back. Không send/reconcile/replay/download mới hoặc tạo/import Handover.
- Handover ANR baseline có input timeout5005ms tại Fabric focus search/InputMethodManager. Dev Client kiểm send advanced Mã dự án, nhập `ui-focus-check` trong React state, mở/đóng keyboard hai lần; receive focus dự án/gói, scroll và Back đều hoạt động. dumpsys không có ANR từ boot. **Không tái hiện; chưa chứng minh root cause, không tuyên bố đã fix.** Không sửa keyboard/Fabric/New Architecture/42A theo phỏng đoán.
- Camera dùng fixture QA hợp lệ project `72f84201-c001-4000-8000-000000000001`, task `94a7f93d-99c5-4d11-a56c-529097ede0a8`: InProgress/MEASURE_ONLY/current actor/firstStart thật. Kiểm liveCamera/GPS, tabs, flash, camera facing, GPSretry, picker mở/Back hủy và close. Không capture/upload/submit. Caller hiện có lưu draft số đo/proof rỗng khi vào; giữ nguyên bản lưu này, không coi việc mở camera là không có local write.
- Chỉ đường: **BE_FIXTURE_BLOCKED** Android E2E. BE SHA `b5c9091a73437e43553d86d139c5260533a5f640`, FieldInspectionWorkflowDtos.cs132/136/139/141 có DefectTarget; FieldInspectionWorkflowRepository.cs201,260–271 có WGS84. GET projects200(1SBX-A),82tasks,82detailGET200 đều defectTarget=null. FE adapter maps detail.defectTarget; CTA cần fresh.coordinates. Không phải BE_CONTRACT_GAP; không fake coordinate/SQL/mutation/bypass. Evidence discovery đã sanitize trong fixture-discovery-details.json.
- Giao dịch mutation và lifecycle offline/security không đổi, không chạy lại để có PASS UI. Không tuyên bố full business/native acceptance; navigation và ANR root cause còn giới hạn như trên.

### Gate cuối và evidence

- `npm run typecheck`: PASS exit0(session55680), source cuối.
- Targeted phù hợp: Sync/Profile/drafts55/55; camera/guidance/gallery/t05b/t06c155/155; harness64/64 và các nhóm Home/tasks/detail đã ghi trước đó PASS.
- Full regression sau sửa source cuối: `node --test --test-concurrency=4 tests/*.test.cjs` → **2430/2430 PASS**,0fail/skip/cancel,exit0,duration176795.1721ms(session16733), Windows/Node/FE baseline+UI diff. Log `full-regression-resume-verified.txt`. Ba lỗi harness ở lần trước được sửa đúng import/props/legacy section và kiểm targeted, không sửa logic để làm test qua.
- `git diff --check`: PASS. Quét added diff + các file mới:0private-key/JWT/credential literal/signed URL,0console log mới. Quét icon/UD06 runtime đã đọc match ngữ cảnh; không nội dung vi phạm mới. Không cài ExpoDoctor/tooling.
- Evidence root: `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/`.
- Profile before đúng: `D:/Screenshots/Screenshot_1795837190.png`; after mới nhất `profile-stat-cells-after.png` (50đã tải), `profile-font115-reduced-motion.png`. `resume-profile-before.png` bị đặt tên sai, thực tế là Sync, **không dùng làm proof Profile**. `profile-final-after.png` trước yêu cầu chia ô, không phải after cuối.
- Sync so sánh cùng state0chờ/2xác nhận: `resume-sync-before.png` / `sync-final-after.png`; bổ sung `sync-font115-reduced-motion.png`, `sync-queue-after.png`, `sync-downloads-after.png`, `draft-generation2-after.png`.
- Home: `home-before-last-page.png` / `home-terminal-after.png`; tasks `tasks-completed-after.png`; Complete `c04-complete-before.png` / `complete-spacing-after.png` cùng fixture và disclosure mở.
- Handover `handover-send-keyboard-after.png`, `handover-receive-keyboard-after.png`; Camera `camera-before-statusbar.png` / `camera-after.png`. Ảnh lưu local, không upload nội bộ.
- Cuối kiểm Android đang mở Profile với ba ô mới. Bảo toàn mọi .cache/DB/log/build output/WIP ngoài task; không stage artifact.

### Commit local và trạng thái bàn giao

- UI/test checkpoint: `11ed674` — `feat(crew): organize sync details and refine profile presentation` (26paths,13production/13test). Đây là UI đã kiểm trên Dev Client với giới hạn mutation/navigation/ANR nêu trên, không phải nghiệm thu mọi chức năng.
- Stage explicit paths, đọc staged diff, staged diff --check PASS trước commit. Không có artifact/DB/log/cache/APK/native output trong commit.
- Worklog này được commit riêng sau UI để tham chiếu đúng SHA. Không push; branch main giữ nguyên. Các untracked ngoài task được bảo toàn.

## Kiểm sâu Công việc / Chi tiết / Hồ sơ hiện trường — 28/11/2026

- Mode IMPLEMENT_AND_SELF_REVIEW theo owner: kiểm trực tiếp các nhánh xem, thu gọn Thông tin ảnh và thiết kế lại Quay lại danh sách. Baseline main `58c962daecc0e1e659b930fbdfb4829f8ac03c0b`; fetch origin/main vẫn `f568a5de9da37cace859eff950336a25f612615b`. Bảo toàn WIP/untracked, không đổi branch/push/build/dependency/tokens/BE/Web.
- KEEP bố cục Công việc và Hồ sơ hiện trường: đã kiểm segments chưa hoàn thành/hoàn thành/khác rỗng, bộ lọc loại công việc, Xóa lọc/Hoàn tất, tìm kiếm không khớp/xóa từ khóa, bàn phím/Back; xem chi tiết FIELD đã nộp, số đo, hai metadata ảnh, preview ảnh và đóng. Kế thừa coverage chi tiết/read-only đã ghi ở trên, không suy đã kiểm mọi trạng thái hoặc giao dịch.
- POLISH Thông tin ảnh: transparent Modal dạng hộp nổi giữa màn, cao theo nội dung và giới hạn safe area; nội dung dài cuộn riêng, tiêu đề và nút Đóng luôn ngoài ScrollView. Đóng bằng X/Đóng/chạm nền/Android Back đã kiểm. Giữ nguyên photoInfoRows, GPS riêng từng ảnh, thời gian và nguồn metadata; không thay tọa độ bằng task/device fix. Caller chỉ trong field-review của Crew.
- Git: component `CrewPhotoInfo` ở `c56769a` dùng pageSheet/full-flex; chưa tìm thấy đúng popup nhỏ cũ qua các revision đã kiểm. Đây là chỉnh presentation theo yêu cầu hiện hành, không tuyên bố khôi phục nguyên mẫu lịch sử.
- POLISH Quay lại danh sách: vùng chạm có nền vàng nhạt/viền/radius và khoảng cách rõ, tối thiểu48dp, nhãn co dòng. Giữ chính xác `router.replace('/(crew)/tasks')`; bấm từ chi tiết nhiệm vụ hoàn thành đã về Công việc.
- Motion: tái dùng CrewPressable ripple/scale100/180ms, content transition280ms hiện có. Hộp thông tin ảnh fade khi được phép; preview/evidence/confirmation modal tại field-review dùng hook Reduce Motion hiện có, không thay handler/guard. Không thêm layout animation/stagger/dependency; nhánh xác nhận xóa/hủy chỉ kiểm source/test, không thực thi mutation trên thiết bị.
- Android Dev Client / Metro: Pixel6Pro Android14 (`emulator-5554`), bundle source hiện tại. Kiểm font1.0 và1.4 cùng animator_duration_scale0; hộp ảnh đọc được, nút đóng không bị che. Đã khôi phục font_scale1.0 và xóa override animator_duration_scale (giá trị ban đầu null). Activity recreation khi đổi cỡ chữ xuất hiện warning linking/navigation-container đã có; dismiss được, không coi là lỗi mới do dialog. Metro error logs sau12:21 không có entry qua tool; không suy mọi diagnostic đều sạch.
- Evidence local: `detail-review-tasks-before.png`, `detail-review-other-empty.png`; `detail-review-detail-before.png` / `detail-review-detail-after.png`; `detail-review-photo-info-before.png` / `detail-review-photo-info-after.png` cùng FIELD fixture `60a04265-501d-45dd-9d4e-43486ce37311`; bổ sung `detail-review-photo-info-large-text.png`. Root evidence giữ nguyên ở Temp/RoadGuard-Crew-UI-20261128, không gửi ra dịch vụ ngoài.
- Verification source cuối: `npm run typecheck` PASS exit0 (chốt lại session20991); `node --test tests/crew-photo-gps.test.cjs tests/crew-ui-restore.test.cjs tests/crew-home-motion.test.cjs` PASS37/37 exit0. Full regression `node --test --test-concurrency=4 tests/*.test.cjs` PASS2432/2432, fail/skip/cancel0, exit0, duration289039.0384ms (session50870), log `full-regression-detail-review.txt`. Không đổi production source sau full regression; không chạy lại full chỉ vì tiếp tục Android QA.
- Self-review toàn bộ7-file diff: chỉ UI/style/motion, export hook và test harness/assertions; không đổi API, nghiệp vụ, route identity, draft/journal/receipt/auth/policy. `git diff --check` PASS; added diff không có credential/private-key/JWT/signed-URL literal hoặc console log mới; quét runtime app/src không match Ionicons/tiền/định mức. LOGIC_TESTED và Android các nhánh xem đã chạy; không phải nghiệm thu HTTP mutation/offline/native/security toàn bộ.
- Commit gate: stage explicit7 source/test paths cho checkpoint UI; worklog riêng sau đó. Không stage APK/cache/DB/log/build output; các artifact/WIP ngoài task được giữ nguyên.
- UI checkpoint đã commit local `8623f9883db22db872a1016927c65f185128e80d` — `fix(crew): compact photo information and clarify task back control`. Staged diff đã đọc đầy đủ, diff check PASS; không push. Emulator cuối ở Công việc/chưa hoàn thành, search rỗng và filter đã reset.
