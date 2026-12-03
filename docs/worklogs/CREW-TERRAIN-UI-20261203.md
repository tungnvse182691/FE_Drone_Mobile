# Crew Terrain UI — implementation và kiểm chứng

Ngày: 03/12/2026. Mode: `IMPLEMENT_AND_SELF_REVIEW`.
Baseline: `dfd29e6c89c7d2c6948526bef7e41ff059cad661`, branch `main`.
Remote đã fetch: `b7a300021605b5809d41218ee5de4b2a44afde71`, ban đầu ahead 6 / behind 0.
Authority: owner duyệt toàn bộ CREW-UI-01→05 trong attachment
`e9e93ce4-eebf-4f49-9605-e4c33407c3eb/Pasted text.txt`, cùng bổ sung KPI MaterialIcons và responsive đa điện thoại.
`NATIVE_ACCEPTANCE_VERIFIED=false`.

## 1. Kết quả triển khai

37 file production thay đổi presentation; không thay API, payload, authority, eligibility, đơn vị,
offline/journal/recovery, GPS/media, native config hoặc dependencies. `src/design-tokens.ts` giữ nguyên;
tái dùng warmColors/warmTypography/reporterTerrain và hai asset Terrain Reporter đã có.
Không dùng logo/icon AI; logo chính thức có nền kem nhỏ, icon là Google MaterialIcons.
Không thay font/icon Android 9 fixes. Không tạo website, HTML prototype hay asset trùng.

Header Crew opt-in nền nâu/contour, Roboto, logo 44dp và control tối thiểu 48dp;
brand/subtitle wrap tự nhiên khi thiếu chỗ. Home dùng BTXM hero, metrics thật và hai CTA dọc.
KPI Công việc: icon cạnh số, nhãn dưới, chọn bằng border; chiều cao tự tăng và đổi hàng theo width/fontScale.
Cards/modal/form/disclosure giữ semantic warning/error/success, action và guard hiện có.
SafeAreaScreen/BottomNav có appearance Crew; default Reporter/Auth/Operator giữ nguyên.
Camera/map chỉ opt-in Crew, ưu tiên viewport; control map Crew 48dp, mặc định role khác giữ nguyên.
Navigation đo chiều cao header/sheet thực tế thay vì giả định chiều cao cố định.

## 2. Mapping đủ 16 route và giới hạn Android

Đường dẫn dưới `app/(crew)/`. Runtime là Dev Client + Metro local trên `emulator-5554`, Android 14.
Đã kiểm bằng điều hướng UI và fixture thật; không mock runtime hoặc tạo mutation chỉ để chụp ảnh.

| Nhóm | Route | Triển khai / runtime đã kiểm |
|---|---|---|
| 01 | home.tsx | Hero, metrics, CTA, danh sách; runtime thường và 360dp/fontScale1.3 |
| 01 | tasks.tsx | KPI/search/filter/list/pagination presentation; runtime 320–430dp, keyboard/filter |
| 01 | receiving.tsx | Card/CTA/lý do tiếp nhận; runtime danh sách 360dp/fontScale1.3; không accept/reject |
| 01 | wo-detail.tsx | Identity/mode/status/action, safety/readback và orchestrator dùng chung; runtime MEASURE_ONLY và NORMAL, lịch sử/kỹ thuật |
| 02 | navigation.tsx | Sheet/header/controls co giãn; source/targeted tests; runtime NOT_RUN: fixture đang kiểm thiếu vị trí hư hại hợp lệ |
| 02 | task-map.tsx | Kế thừa CrewTaskMap/MapLibre; runtime Tuyến, Đoạn 1/2, dock ẩn |
| 02 | report-defect.tsx | Thông tin khuyết tật của nhiệm vụ, không phải tạo phản ánh mới; runtime read-only |
| 02 | viewfinder.tsx | Camera/overlay/control appearance Crew, vị trí shutter giữ; source/targeted tests, runtime capture NOT_RUN: không tạo ảnh/draft để QA |
| 03 | field-review.tsx | Hồ sơ/số đo/đơn vị/vị trí/ảnh/modal; runtime hồ sơ đã gửi/cần bổ sung read-only |
| 03 | progress.tsx | Runtime NORMAL ebcdca88: chuẩn bị số đo/ảnh, mở rộng các bước; không start/finish |
| 03 | complete.tsx | Runtime NORMAL ebcdca88: chưa kết thúc thi công, AFTER chưa mở; local 0/0/0 và disclosure; không claim work finished/PM accepted |
| 03 | repair-correction.tsx | Runtime NORMAL ebcdca88: chưa có lượt gửi, mở lịch sử biên nhận trống; không gửi bổ sung |
| 04 | sync.tsx | Runtime overview, trạng thái local/connectivity/device/recovery trung thực; không replay |
| 04 | sync-details.tsx | Kế thừa shared offline panels; runtime chi tiết ở 360dp/fontScale1.3, không dispatch |
| 04 | notifications.tsx | Runtime list và disclosure 360dp/fontScale1.3; giữ chưa đọc, không mark-read |
| 04 | profile.tsx | Runtime identity/settings/scroll 360dp/fontScale1.3; không logout |

CREW-UI-05 là foundation/shared/modal/accessibility xuyên nhóm. `_layout.tsx` giữ 4 tab,
route identity/dangerouslySingular và ẩn dock camera/map/keyboard như trước.
`task-map.tsx`, `sync-details.tsx` không cần edit riêng vì nhận presentation từ component chung.
`wo-detail.tsx` chứa NormalRepairBootstrap dùng bởi nhóm 03, được commit nguyên file ở nhóm 01;
không tách/copy orchestrator nghiệp vụ.

Màn sâu đã mở: thông tin ảnh/GPS, lịch sử 7 sự kiện, kỹ thuật, tuyến/đoạn,
filter/search keyboard, sync details, notification disclosure, milestones, closeout local disclosure,
correction receipt history empty. Editor số đo/vị trí đã đổi presentation và source review,
nhưng Android editable NOT_RUN: đóng editor gọi `run('save')`, có thể tự ghi draft.
Không mở/đóng hai editor để làm thay đổi nháp hiện tại. Không ép state hoặc bypass guard.
Các trạng thái safety thực thi, AFTER verified, gửi closeout/correction và PM acceptance chưa được nghiệm thu.

## 3. Responsive và evidence

Không hardcode model OPPO/Pixel hoặc tắt accessibility scaling. Layout dựa width/fontScale,
flex/wrap, minHeight, safe-area và scroll; typography không ép giảm để vừa card.

| Viewport xấp xỉ | fontScale | Runtime quan sát |
|---|---:|---|
| 411dp (Pixel gốc) | 1.0 | Header/Home/tasks/detail/map/field/support và NORMAL read-only |
| 430dp | 1.0 | KPI 3 cột |
| 390dp | 1.3 | KPI ô chính toàn hàng, hai ô còn lại hàng dưới |
| 360dp | 1.0 | KPI ô chính toàn hàng, hai ô còn lại hàng dưới |
| 360dp | 1.3 | KPI 3 hàng; Home CTA/heading, sync details/profile/receiving/notification wrap và scroll |
| 320dp | 1.3 | KPI 3 hàng, không ép nhãn/số vào 3 cột |

Pixel đã khôi phục `wm density reset` → Physical density 560, font_scale=1.0,
1440×3120px; không thay kích thước vật lý. Không mở thêm emulator, không thao tác OPPO.
Đây là kiểm tra responsive trên Android emulator, không phải OPPO Android9/iPhone acceptance.

Baseline và 9 demo đã duyệt giữ tại `.cache/crew-terrain-concepts-20261203/`:
`demo-home`, `demo-tasks`, `demo-detail`, `demo-field`, `demo-complete`, `demo-sync`,
`demo-notifications`, `demo-profile`, `demo-photo-info` (PNG).
9 baseline: `baseline-home`, `baseline-tasks`, `baseline-detail`, `baseline-field`, `baseline-sync`,
`baseline-notifications`, `baseline-profile`, `baseline-map-segment1`, `baseline-history-technical-expanded` (PNG).
18 PNG tổng 14,927,237 B. Demo complete dựa source, không phải task đã hoàn tất thật.
Ảnh AI chỉ art direction; không dùng số liệu/ngày/logo/icon dựng lại trong runtime.
Concept trước đó dựa fixture ce24519f và 16f6fa58; không trộn danh tính hai hồ sơ.

Evidence sau triển khai: `.cache/crew-terrain-implementation-20261203/`.
- `after-home.png`, `after-home-360-font130.png`.
- `after-tasks.png`, `after-tasks-430.png`, `after-tasks-390-font130.png`,
  `after-tasks-360.png`, `after-tasks-360-font130.png`, `after-tasks-320-font130.png`.
- `after-task-filters.png`, `after-tasks-keyboard.png`, `after-detail.png`,
  `after-field.png`, `after-photo-info.png`, `after-history-technical.png`,
  `after-map-segment1.png`, `after-report-defect.png`.
- `after-sync.png`, `after-sync-details-360-font130.png`, `after-profile-360-font130.png`,
  `after-receiving-360-font130.png`, `after-notifications-expanded-360-font130.png`.
- `after-progress.png`, `after-complete.png`, `after-repair-correction.png`.

Fixture 16f6fa58 / QA-LINKED-MOBILE-01 là MEASURE_ONLY cần bổ sung;
route version `394c2cde-d4ee-453a-af0c-f22dfdbf007c`, 2 đoạn, SRID32648/WGS84,
hồ sơ hệ tọa độ chưa xác nhận. Map tải được nhưng có nền xanh/nhãn Cambodia ở evidence lịch sử;
chưa xác minh correctness địa lý, không đổi coordinate/tiles hoặc thêm marker giả.
Thông tin ảnh thiếu GPS/accuracy được giữ nguyên, không bù bằng tọa độ task/điện thoại.
Fixture NORMAL ebcdca88 / QA-CREW-SAFETY-01 chỉ dùng xem trước thi công và hồ sơ chưa gửi.
Home 45/5 và scope tiêu đề 50 là dữ liệu/query hiện hành; không đổi logic đếm để khớp demo.

## 4. Quality gates

- `node node_modules/typescript/bin/tsc --noEmit`: PASS exit0 ở source cuối; không production edit sau kết quả này.
- Full regression đúng một lượt, giảm concurrency vì RAM thấp:
  `node --test --test-concurrency=2 tests/*.test.cjs` → 2627 tests, 2588 PASS / 39 FAIL, exit1.
  Log `full-regression.log`. Không tuyên bố full suite xanh.
- 35 failure Crew là assertions palette/layout cũ hoặc harness thiếu warm tokens;
  cập nhật presentation assertions và load token production, không bỏ assertions nghiệp vụ.
- Focused follow-up: `node --test --test-concurrency=2 tests/crew-polish-layout.test.cjs tests/dot-c-crew-filter.test.cjs tests/operator-header-polish.test.cjs tests/ui-compat-01.test.cjs tests/h01b.test.cjs tests/t05a.test.cjs tests/t05b.test.cjs tests/t06a.test.cjs tests/t06b.test.cjs tests/t06c.test.cjs`
  → 322/322 PASS, log `focused-followup.log`.
- Final affected: `node --test --test-concurrency=2 tests/dot-c-crew-filter.test.cjs tests/crew-terrain-ui.test.cjs tests/crew-home-motion.test.cjs tests/crew-ui-restore.test.cjs`
  → 49/49 PASS, log `final-layout-tests.log`.
- Focused forms/map/support/policy cũng đã chạy trong lượt triển khai; không cộng số test trùng và không chạy lại full suite để commit.
- 4 failure còn ngoài scope WIP Login: `fix01-ui.test.cjs` (logo64 so với style100% hiện hành),
  `t02.test.cjs` (3 ca harness tìm CinematicLoginField.ts thay vì .tsx). Không sửa Auth/harness WIP để làm xanh báo cáo Crew.
- Review diff/caller/handlers/guards: action/disabled/loading giữ nguyên; chỉ thêm accessibility expanded cho sheet.
  Không có diff `src/api`, `src/offline`, `src/store`, tokens, package/config/plugins/modules.
- Scoped diff-check PASS; added-line privacy scan không thấy secret/logging mới.
  Runtime UI icon scan không thấy bộ icon khác MaterialIcons; UD-06 scan không thấy vi phạm mới.

## 5. Tài nguyên và storage hygiene

| Mốc | C trống (B) | D trống (B) | RAM khả dụng |
|---|---:|---:|---:|
| Đầu implementation | 5,851,533,312 | 39,993,602,048 | 2,150,707,200 B |
| Trước chốt worklog | 909,533,184 | 41,864,093,696 | 2,322,732 KiB |

C còn rất thấp: không build/native/APK/full regression lại. Không tự dừng Metro/Docker,
xóa cache/pagefile/AVD hoặc chuyển dữ liệu/đóng ứng dụng owner. Disk biến động toàn máy không coi là dung lượng task giải phóng.
Chỉ cleanup 3 file tạm thuộc concept sau khi mapping/evidence quan trọng được chuyển vào worklog này:
`prompts.json` (22,623 B), `README.md` (23,984 B), `prompt-photo-info.txt` (2,214 B).
Đã xóa đúng 3 đường dẫn trên, xác minh kích thước thực tế: 48,821 B. Giữ 18 PNG concept/baseline,
ảnh runtime và 3 log đối chứng. Không tạo video/APK/source copy; bản gốc ImageGen trong Codex giữ nguyên.
Không xóa dữ liệu, journal, database, media, APK hiện hành/rollback hoặc evidence lịch sử.

## 6. Checkpoint Git

Commit theo 5 nhóm hoàn chỉnh, foundation trước để route dùng appearance đã có:

| Nhóm | Phạm vi commit | Trạng thái |
|---|---|---|
| 05 foundation | AppHeader/BottomNav/SafeAreaScreen/Crew layout, token test helper, role-isolation tests | `592c77c`, staged diff-check và allowlist PASS |
| 01 | Home/tasks/receiving/detail, facts/technical/safety/shared bootstrap, tests | `335e951`, staged diff-check/allowlist PASS; giới hạn fixture giữ nguyên |
| 02 | Navigation/map/defect/camera, shared map/camera, tests | `6833ab5`, staged diff-check/allowlist PASS; camera/navigation runtime còn NOT_RUN như mục 2 |
| 03 | Field/progress/complete/correction, preview/photo/readback, tests | `dca1d98`, checkpoint source/gates và runtime read-only đạt; editor editable/capture/mutation còn NOT_RUN như mục 2 |
| 04 | Sync/notifications/profile, offline presentation, tests, final closeout | `fbcd2a6`; source/runtime/gates đạt trong giới hạn mục 2 |

Không stage Login WIP, 10 Knowledge Space LF/CRLF, cache/assets/login/components/login,
cinematic-login test, hai offline handoff worklog hay JVM crash logs. Bảo toàn fingerprint tracked WIP trước/sau.
Không push/merge/đổi branch/reset/stash/clean/rebase; không rebuild hoặc đổi môi trường.
Các giới hạn runtime ở mục 2 còn là acceptance pending, không tự đánh dấu toàn bộ native/nghiệp vụ PASS.

## 7. Chốt checkpoint và bổ sung owner về KPI Trang chủ

- Fingerprint SHA Git của 14 tracked WIP ngoài scope giữ nguyên so với đầu task (Login, helper và Knowledge Space).
- Docker API develop-3886427, SQL, Mailpit healthy; MinIO running. Metro 8081 vẫn chạy, HTTP status 200. Không rebuild/restart Docker.
- Đo cuối: C 259,379,200 B; D 41,860,169,728 B; RAM 876,818,432 B. Không xóa cache/dữ liệu để lấy chỗ.
- Owner bổ sung: hai KPI Home chưa đồng bộ Công việc. Source xác nhận Home chưa render icon, còn border trái và typography 32/40; Công việc dùng icon cạnh số 26/34 và nhãn dưới. Chỉ sửa presentation theo Công việc, giữ phép đếm/query/filter/action hiện có.
- Home dùng MaterialIcons list/check-circle-outline, cùng palette/background/border/radius/spacing; đổi hàng theo width/fontScale, không khóa cỡ chữ.
- Ca hồi quy mới FAIL trước fix vì thiếu hàng icon, sau fix cùng focused Home/header: 18/18 PASS; TypeScript chạy lại exit0. Không chạy lại full suite.
- Runtime Home sau bổ sung: Pixel 411dp/font1.0, 320dp/font1.3; icon/số/nhãn đầy đủ, số thật 45/5. Đã khôi phục density560/font1.0.
- Evidence trước: after-home.png; sau: after-home-kpi.png và after-home-kpi-320-font130.png (cùng thư mục runtime). Ảnh after-home-360-font130.png là checkpoint trước bổ sung KPI, không dùng làm source UI mới nhất.
- Xóa thêm before-home-kpi.png (613,769 B): ảnh chụp nhầm màn Công việc, do chính lượt này tạo, không cần giữ. Tổng file tạm đã xóa 662,590 B; không quy biến động C/D toàn máy thành dung lượng giải phóng của task.
- Sau thay đổi density, Dev Client có cảnh báo linking nhiều nơi trong development. Không có sửa navigation/root provider trong phần KPI; nguyên nhân cảnh báo chưa xác minh, không coi là regression đã được chứng minh hoặc tự sửa ngoài scope.
- Bổ sung KPI Home được commit riêng cùng test/worklog theo một đơn vị sửa hoàn chỉnh; không sửa lại các commit đã tồn tại.
