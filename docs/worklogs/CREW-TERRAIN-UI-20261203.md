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

## 8. Adaptive Crew và kiểm tra offline theo bổ sung owner — 04/12/2026

Mode `IMPLEMENT_AND_SELF_REVIEW`, baseline `ec59e6d`, branch main. Trước edit/chốt đã fetch
origin/main: ahead12/behind0, remote `b7a300021605b5809d41218ee5de4b2a44afde71`.
Không push. Giữ nguyên 14 fingerprint tracked WIP ngoài scope đã ghi ở mục 6–7.

### Phạm vi và nguyên nhân

- Width hẹp và fontScale lớn làm visual cố định chiếm nhiều diện tích. Điều kiện KPI Home cũ
  còn tính cả padding cố định như phần chữ được scale nên xuống một cột sớm.
- Thêm `crewCompact` trong nguồn token hiện có và helper `crewAdaptiveLayout`: viewport dưới
  380dp dùng visual header/logo/icon/text/spacing gọn hơn; không nhân scale toàn app, không
  điều kiện tên máy, không khóa fontScale. Actions vẫn ít nhất 48dp; hai nút Home vẫn xếp dọc.
- Home giữ hai KPI cạnh nhau ở 360/font1.15 và 360/font1.3; 320/font1.3 được xuống hàng
  khi thiếu chỗ. Công việc giữ nguyên quy tắc ba nhóm và selected/filter/count/navigation.
- Shared AppHeader/BottomNav/SafeAreaScreen chỉ opt-in Crew; Reporter/Operator/default
  không đổi visual. Pixel 411/font1.0 giữ các giá trị visual đã duyệt. Insets từ provider và
  dock giữ một lần; compact padding phải cho phép Home override `padding:0` để hero full-bleed.
- Owner chỉ mũi tên “Hướng dẫn nhiệm vụ”: runtime trước sửa toggle expanded đúng nhưng
  cả hai trạng thái đều chỉ có nội dung hai dòng, bounds176px giống nhau, chỉ đổi caret.
  Bỏ disclosure và giới hạn hai dòng, hiển thị đầy đủ hướng dẫn trong màn cuộn. Không đổi
  source snapshot, handler ký/start/submit/download/sync hoặc guard nghiệp vụ.

### Evidence runtime và giới hạn offline

Chỉ Pixel emulator-5554 Android14; đối chiếu 411dp/font1.0 với 360dp/font1.15 bằng density
560/640, không thay độ phân giải. Đây không phải Android9 physical/iPhone acceptance.
Ảnh trong `.cache/crew-terrain-implementation-20261203/`:

- Trước: `compare-home-411-font100.png`, `compare-home-360-font115.png`,
  `compare-tasks-411-font100.png`, `compare-filter-411-font100.png`,
  `compare-field-411-font100.png`, `compare-field-360-font115.png`,
  `compare-field-details-360-font115.png`.
- Sau: `after-home-411-font100.png`, `after-home-360-font115.png`,
  `after-tasks-360-font115.png`, `after-filter-360-font115.png`.
- Offline sau bỏ disclosure: `after-offline-guidance-360-font115-api-blocked.png`.
  Ảnh `offline-read-360-font115-no-network.png` là bước trước sửa, chỉ tắt radios;
  không dùng riêng ảnh đó để khẳng định API localhost đã bị chặn.

Nhãn READY không hardcode: `src/api/crewOfflinePreparation.ts` inspector kiểm journal,
device/session/actor/environment/partition/revocation/snapshot/version/editor source;
chỉ `editorReady` mới trả READY. CTA READY mở bản lưu, không tự tải hoặc replay.
Reader `crewOfflineField.ts` → `crewOfflineDevice.ts` đọc/validate persisted snapshot.
Đã đối chiếu read-only BE `3886427274263c0531af23291e01d7154faa08a8`,
`OfflineWorkflowController` và source liên quan; không mutation BE/SQL/Docker.

Runtime dùng bản lưu thật fixture 16f6fa58 / QA-LINKED-MOBILE-01, tải lúc
00:37:58 04/12/2026. Tắt Wi-Fi/data và tạm gỡ riêng ADB reverse18181 (giữ8081 Metro),
`dumpsys connectivity`: `Active default network: none`, `ip route` trống,
`toybox nc -w 1 127.0.0.1 18181`: `Connection refused`. Sau đó bấm lại
“Mở nhiệm vụ offline”: đọc được ngày tải/hướng dẫn thật, không còn disclosure.
Trạng thái SupplementRequired vẫn báo không cho nhận/bắt đầu mới; không bypass.

Kết luận: đọc bản lưu khi API không truy cập được đã VERIFIED trên Pixel QA.
Ký/gửi/replay/receipt/restart toàn lifecycle chưa kiểm trong bổ sung này; không suy toàn bộ
offline production PASS. `NATIVE_ACCEPTANCE_VERIFIED=false` giữ nguyên; QA native provider
chỉ cho debuggable + emulator + local sandbox18181, không mở production gate.
Đã restore Wi-Fi/data=1, reverse18181, density560/fontScale1.0; Metro8081 vẫn giữ.

### Quality gates và tài nguyên

- `node --test --test-concurrency=1 tests/crew-home-motion.test.cjs tests/crew-terrain-ui.test.cjs tests/ui-compat-01.test.cjs tests/dot-c-crew-filter.test.cjs tests/crew-polish-layout.test.cjs tests/operator-header-polish.test.cjs`: 50/50 PASS.
- Sau sửa full-bleed padding: `node --max-old-space-size=256 --test --test-concurrency=1 --test-name-pattern='Crew compact content' tests/crew-terrain-ui.test.cjs`: 1/1 PASS.
- Sau bỏ disclosure: `node --max-old-space-size=256 --test --test-concurrency=1 --test-name-pattern='REPAIR screen' tests/crew-offline-field.test.cjs`: 4/4 PASS, guard/action tests hiện có.
- TypeScript final: `node --max-old-space-size=768 node_modules/typescript/bin/tsc --noEmit`: exit0.
  Lượt giới hạn512MB trước đó V8 heap OOM, không phải diagnostics TypeScript; không che lỗi đó.
- Scoped diff-check PASS; đọc toàn diff/caller, không đổi API/storage/offline/security/font/native.
  Runtime icon/UD-06 và added-line privacy scan không phát hiện vi phạm mới.
- Không chạy lại full regression; kết quả và 4 failure Login WIP ở mục 4 giữ nguyên, không claim full xanh.
- Đầu bổ sung C khoảng0.19GiB, D38.97GiB. Trước chốt C201,236,480 B,
  D41,844,772,864 B. RAM dao động khoảng0.36–0.83GiB; chạy check tuần tự, không native build.
  Chỉ thêm ảnh tĩnh trên D phục vụ đối chiếu, không video/APK/source copy; không xóa thêm artifact,
  cache, database, journal hoặc dữ liệu owner. Biến động dung lượng toàn máy không phải thu hồi của task.
- Giới hạn acceptance các route/fixture ở mục 2 vẫn giữ, không tự mở lại audit toàn hệ thống.

## 9. Nhiệm vụ offline: hierarchy và kiểm luồng gửi thật — 04/12/2026

Mode `IMPLEMENT_AND_SELF_REVIEW`, baseline `80ca857`, branch main; đã fetch origin/main,
remote `b7a300021605b5809d41218ee5de4b2a44afde71` (ahead13/behind0 trước commit).
Chỉ sửa `CrewOfflineFieldTask.tsx`, regression tương ứng và mục worklog này.
Giữ WIP Login, helper test và 10 tài liệu Knowledge Space; không push/build/Ubuntu/OPPO.

### Root cause và bản sửa

- Các đoạn hướng dẫn, metadata, authority và trạng thái thành công nằm ngang cấp, khoảng
  cách rời rạc. Gom hướng dẫn vào một surface, metadata cạnh heading; tách footer đối soát,
  rút câu trùng, dùng mục “Bước tiếp theo” với các action liên quan đặt cạnh nhau theo chiều dọc.
- Có lỗi trình bày trạng thái thật: sau mở lại nháp có `offlineStart`, màn hình không còn CTA
  bắt đầu nhưng rơi vào câu “Bản dữ liệu này không cho phép tạo thao tác nhận / bắt đầu mới”.
  Thêm nhánh “Đã bắt đầu trên thiết bị”, giữ “Chưa gửi tới máy chủ” và đường mở hồ sơ/ký.
  Không sửa journal, signed bytes, handler nghiệp vụ, authority hoặc eligibility.
- Thông báo thành công nhận/bắt đầu và ký FIELD không lặp lại đoạn status đang hiển thị.
  Diagnostic lỗi bắt đầu chỉ in mã thuộc allowlist; không log raw error, actor hoặc credentials.
  Lần bắt đầu đầu tiên từng thất bại nhưng không có exception gốc. Sau đổi Dev Client sang
  Metro localhost, cùng logic thao tác được; chưa đủ bằng chứng xác định root cause lần lỗi đó.

### ANDROID_E2E_VERIFIED / HTTP_VERIFIED trong sandbox

Chỉ Pixel emulator-5554 Android14, Dev Client/source tại baseline + diff nêu trên;
BE/runtime pin `3886427274263c0531af23291e01d7154faa08a8`,
image `roadguard-crew-sandbox-api:develop-3886427`, API local18181.
Tái dùng fixture riêng có sẵn `QA-LINKED-MOBILE-05`, task
`5ea236e0-0c2b-478b-b3d1-bc9a405be03b`, project
`72f84201-c001-4000-8000-000000000001`; MEASURE_ONLY, không sửa chữa hoặc seed thêm.

1. Tắt Wi-Fi/data, gỡ riêng reverse18181; giữ Metro8081. Nhận/bắt đầu local, nhập độ sâu
   2.5cm và lưu nháp; instrument QA-sandbox-ruler, method QA-direct-measurementg
   (ký tự g cuối là metadata nhập thử), chưa có tọa độ, không tạo position proof giả.
2. Chụp một ảnh BEFORE bằng camera; giữ media vault/checksum/seal. Ký hồ sơ khi chưa có mạng.
3. Khôi phục mạng/reverse18181, gửi riêng gói này qua UI. App hiện 0 chờ / 1 đã xác nhận /
   0 cần xử lý. Force-stop/mở lại Dev Client vẫn giữ kết quả xác nhận.
4. GET batch và từng origin đều HTTP200, `COMMITTED`, `durableAcknowledgment=true`,
   origin readback khớp batch; không lấy batch200 làm bằng chứng thay từng item.

Batch `442ece25-7192-4534-8690-9ec2eb7a38bc`:

| Kind | Origin | Readback |
|---|---|---|
| FIELD_ACCEPT | `7a649313-edce-4fd8-9baa-523537abde80` | COMMITTED + durable ACK |
| FIELD_START | `2be90f0a-b31f-4cfe-aedc-a89908eee3fe` | COMMITTED + durable ACK |
| FIELD_SUBMISSION | `5a576139-0bfa-4c7c-8825-217d6aaf7d66` | COMMITTED + durable ACK |

Submission admission `81e844be-db0c-418e-8b8f-a26f87d11010`; ảnh có
fileId `1c7b2317-ee8a-47bc-ab06-d9158e8b9e2c`, uploadStatus VERIFIED, size/declaredSize
33583B và checksum khớp. Task readback `Submitted`, latestSubmissionId đúng origin trên;
submission readback giữ 2.5cm. Declaration gốc vẫn có evidence.fileId=null; admission có
fileId thật VERIFIED, không sửa declaration bất biến để điền ID sau upload.

**Giới hạn:** readiness `INCOMPLETE`, missingReasons `LOCATION_UNKNOWN` vì locationProof=null.
Đã chuyển giao hồ sơ thành công không có nghĩa PM nghiệm thu hoặc hồ sơ đủ vị trí.
Luồng này không chứng minh recovery mọi hồ sơ lịch sử hoặc mọi loại REPAIR.
Native signer là QA provider giới hạn debuggable/emulator/local sandbox; không cấp production
authority. Sau reconnect/recreation emulator, Đồng bộ vẫn giữ 1 xác nhận nhưng có cảnh báo
chưa đủ xác thực thiết bị cho lượt ký mới; không đăng ký lại hoặc hạ gate chỉ để chụp ảnh.
`NATIVE_ACCEPTANCE_VERIFIED=false`; không claim Android9 physical/iPhone PASS.

Evidence giữ trong `.cache/crew-terrain-implementation-20261203/` (không commit artifacts):

- Trước: `offline-start-failed.png` và ảnh owner clipboard kết thúc `6b85e602-ba39-48f8-9cd9-22b920152416.png`.
- Offline đã ký: `offline-signed-local-411-font100.png`.
- Đồng bộ: `offline-sync-confirmed-411-font100.png`.
- HTTP readback đã lọc an toàn: `offline-runtime-readback.json`, `offline-submission-readback.json`.
- UI sau sửa cùng fixture/trạng thái server-confirmed: `after-offline-411-font100.png`
  (548957B), `after-offline-360-font115.png` (572883B); đã mở ảnh kiểm trực tiếp, không có
  chữ/nút/icon tràn hoặc cắt. Ghi đè đúng ảnh sau tạm chụp khi Refreshing của lượt này.
  Trạng thái trước/sau lifecycle khác nhau vì gói QA đã được nộp; không gửi lại để tái tạo ảnh.

Density560/fontScale1.0 tương ứng411dp; density640/fontScale1.15 tương ứng360dp trên cùng
Pixel1440px. Đã restore density560/fontScale1.0, mạng và reverse8081/18181; không mở emulator mới.
Hierarchy tool từng timeout do uiautomator “UiAutomationService already registered”, chưa
phải bằng chứng crash RoadGuard. Emulator sau interruption từng offline, nay đã online.
Đổi density có cảnh báo linking nhiều nơi, đã từng ghi ở checkpoint trước; không sửa ngoài scope.

### Nguồn các lựa chọn Vị trí quan sát

- FE `src/utils/crew-position-proof.ts:4`: choices được dẫn xuất từ task/geometry API.
  Có routeVersionId hợp lệ mới đề xuất “Đối chiếu lý trình”; có segment thật và range hợp lệ,
  khớp task/project/routeVersion/segmentSet mới thêm “Đối chiếu phân đoạn”. Có slab/layout thì
  dùng “Đối chiếu ký hiệu tấm”. Luôn có “Chưa xác định”; không hardcode ba lựa chọn cho mọi task.
- `app/(crew)/field-review.tsx:415,856` dùng helper và render choices; chọn UNKNOWN trả null
  (`crew-position-proof.ts:21`), không tự xác nhận. Lý trình cần giá trị thực, phân đoạn cần
  chọn segment thật và lý trình trong range; ký hiệu tấm cần nhập mã đã đối chiếu.
- BE tại pin trên, `FieldInspectionWorkflowRepository.Intake.cs:131–181` kiểm readiness:
  null/UNKNOWN → LOCATION_UNKNOWN; checklist thiếu/sai nguồn → POSITION_CHECKLIST_INSUFFICIENT.
  Đây là bằng chứng người dùng đối chiếu vị trí, không phải ba mức GPS hoặc ba trạng thái tiến độ.
  Không sửa logic này trong checkpoint UI.

### Gates và tài nguyên

- Regression mới đã RED trước fix nhánh persisted local start; `crew-offline-field.test.cjs`
  75/75 PASS sau nhóm sửa chính. Sau rút success notices, chạy đúng 9 screen cases bị ảnh hưởng:
  `node --max-old-space-size=256 --test --test-concurrency=1 --test-name-pattern='offline task separates|offline snapshot|persisted local FIELD|REPAIR screen|REPAIR snapshot|takeover REPAIR screen' tests/crew-offline-field.test.cjs`: 9/9 PASS.
- TypeScript: `node --max-old-space-size=640 node_modules/typescript/bin/tsc --noEmit`: exit0.
  Tái dùng kết quả còn hiệu lực, không chạy lại full regression; giới hạn full suite/WIP ở mục trước giữ nguyên.
- Đọc toàn scoped diff/caller; diff-check PASS. Scan runtime app/src không có icon library thay
  MaterialIcons hoặc nội dung UD-06 mới. Added lines không có secret/PII; log chỉ allowlisted codes.
- Đầu phần chốt sau interruption C557142016B (~0.52GiB), D41841442816B (~38.97GiB).
  Sau ảnh đối chiếu C950726656B (~0.89GiB), D41840631808B (~38.97GiB).
  C vẫn rất thấp; không build, không tác vụ nặng, không tự xóa cache/dữ liệu hay đổi pagefile.
  Chỉ giữ ảnh/evidence/helper read-only trên D cần cho truy vết, không video/source copy/APK mới.
  Không thu hồi dung lượng chủ động; biến động toàn máy không phải cleanup của task.

## 10. Bỏ lựa chọn UNKNOWN và rút hướng dẫn hồ sơ — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; checkpoint nền d8bfaf5, BE readonly pin
3886427274263c0531af23291e01d7154faa08a8. Owner yêu cầu bỏ lựa chọn
“Chưa xác định” và rút chữ trong Vị trí quan sát / Ảnh bằng chứng.

- Bỏ radio UNKNOWN khỏi helper tạo choices; không chọn mặc định một nguồn thay thế.
  Các nguồn lý trình/phân đoạn/ký hiệu tấm vẫn chỉ xuất hiện khi task có dữ liệu hợp lệ.
  Giữ xử lý UNKNOWN/null cho dữ liệu cũ; không sửa draft đã lưu, không đổi readiness BE.
  Đối chiếu BE `FieldInspectionWorkflowRepository.Intake.cs:131–181` tại pin trên:
  null/UNKNOWN vẫn thiếu vị trí. Ghi chú “luôn có Chưa xác định” ở mục 9 là hành vi trước sửa.
- Tóm tắt draft trống: “Chưa bổ sung vị trí”. Không có nguồn: nói rõ nhiệm vụ thiếu dữ
  liệu dấu mốc; không giả xác nhận. Giữ validation, đơn vị ở input, handler lưu và gửi.
- Intro còn “Chọn dấu mốc đã đối chiếu.”; ảnh còn “Ảnh đã gửi được giữ lại. Thêm ảnh nếu cần.”
  Không đổi card/tokens/MaterialIcons/API/security/journal hoặc upload.

### Verify và review

- Test RED trước sửa helper: 3 failures đúng lựa chọn UNKNOWN. Sau sửa:
  `node --max-old-space-size=256 --test --test-concurrency=1 tests/crew-position-proof.test.cjs tests/crew-field-instrument-edit.test.cjs`: 24/24 PASS.
- Test modal bổ sung sau lượt trên:
  `node --max-old-space-size=256 --test --test-concurrency=1 --test-name-pattern='FIELD position editor' tests/crew-field-instrument-edit.test.cjs`: 1/1 PASS.
  Chứng minh bỏ radio không tạo bằng chứng vị trí, lưu chưa chọn vẫn null.
- Sau rút copy ảnh: `node --max-old-space-size=256 --test --test-concurrency=1 tests/crew-field-feedback-state.test.cjs`: 20/20 PASS.
- `node --max-old-space-size=640 node_modules/typescript/bin/tsc --noEmit`: exit0 trước
  lượt thay string literals cuối; tái dùng kết quả typecheck, không chạy full regression lặp.
- Review scoped diff + caller, diff-check PASS; thay đổi chỉ choices/copy/selection presentation
  và assertions liên quan. Không thêm dependency/icon khác, secret/PII hoặc nội dung UD-06.
- Runtime Dev Client/Metro8081 trên emulator-5554 Android14, fixture sandbox
  16f6fa58-2363-4b68-ac51-2ac8349aeeac (SupplementRequired), cùng source/trạng thái.
  Mở hồ sơ và Chỉnh vị trí: đúng 2 lựa chọn thật, chưa chọn, không UNKNOWN. Copy mới hiển
  thị ở cả 411dp/font1.0 và 360dp/font1.15, không cắt chữ/nút/icon; đã mở PNG kiểm trực tiếp.
  Không gửi lại hồ sơ hoặc tạo fixture để chứng minh sửa presentation này.

Evidence sau trong `.cache/crew-terrain-implementation-20261203/`, không stage:

- `after-position-options-411-font100.png` (466170B), `after-position-options-360-font115.png` (466114B).
- `after-field-copy-411-font100.png` (555627B), `after-field-copy-360-font115.png` (558919B).
- Before: ảnh owner clipboard `1f6faa1d-af46-4daa-b4ef-ee74d74bdef9.png` và
  `58a90be2-1f6e-4ef1-88b7-7565180c8aa8.png`. Ghi đè đúng ảnh411 trung gian của lượt này
  bằng trạng thái copy cuối; không xóa cache/evidence khác.

Đã restore density560/fontScale1.0; không thao tác OPPO/iPhone, không native build.
C trước 939274240B, sau 922669056B; D trước 41840558080B, sau 41838379008B.
Giữ 4 ảnh nhỏ phục vụ nghiệm thu; không tạo video/APK/source copy, không cleanup dữ liệu owner.
Warning linking khi đổi density đã ghi ở mục9, ngoài scope; không coi đó là crash mới.
WIP Auth/Login/Knowledge Space cùng untracked khác giữ nguyên, không stage vào checkpoint này.
`NATIVE_ACCEPTANCE_VERIFIED=false`; responsive Android14 không chứng minh Android9 physical PASS.

## 11. Số đo: bàn phím và tóm tắt yêu cầu — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main f009467. Owner báo bàn phím che
“Phương pháp đo thực tế”, phần đầu Số đo hiện trường lặp ý và nhiều chữ.

- Root cause: SafeAreaScreen chỉ dùng automaticallyAdjustKeyboardInsets (iOS), nên
  modal full-screen Android không thu vùng cuộn theo bàn phím. Thêm KeyboardAvoidingView
  behavior=height cho Android khi đồng thời opt-in scroll + keyboardAware, bao gồm header/
  safe area cùng hệ tọa độ. Caller hiện tại chỉ hai modal Số đo/Vị trí trong field-review;
  không sửa native config hoặc các màn không opt-in.
- Gộp hai intro thành một card trung tính: tên số đo, Đã nhập/Chưa nhập và ngưỡng gốc.
  Giữ Bắt buộc ở từng số đo, API-146 range/unit, handler thêm/sửa/lưu, validation và draft.
  Assertion UI đổi theo copy mới; giữ assertions nghiệp vụ, sample identity và restore.

### Verify / review

- `node --test tests/crew-safearea.test.cjs tests/crew-field-instrument-edit.test.cjs tests/crew-field-feedback-state.test.cjs tests/crew-terrain-ui.test.cjs`:
  53/53 PASS sau keyboard fix. Sau tinh chỉnh summary, chạy lại đúng suite thay đổi:
  `node --test tests/crew-field-instrument-edit.test.cjs`: 20/20 PASS, không cộng thành 73 test riêng.
- `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`: exit0
  trên source cuối. Diff-check PASS; review toàn scoped diff/caller, không secret/PII mới,
  không thêm icon library, dependency, API hoặc nội dung UD-06. Không full regression/build.
- Runtime Dev Client + Metro8081, emulator-5554 Android14, task sandbox 32838773
  (QA Fast Track 03). Kiểm 411dp/font1.0 và 360dp/font1.15 (wm size1260x2730,
  density560): method input hiện trọn trên Gboard, header không nhảy; cuộn dismiss keyboard,
  Xong số đo này thu form và Lưu nháp số đo truy cập được. Lưu rồi mở lại còn 5cm,
  card ngưỡng giữ 1–10cm. Không nộp hồ sơ hoặc tạo fixture mới.
- Đã restore wm size reset, density560/font1.0. Không thao tác OPPO/iPhone;
  đây là responsive test Android14, không chứng minh Android9 physical PASS.
  `NATIVE_ACCEPTANCE_VERIFIED=false`.

Evidence không stage: `.cache/crew-field-keyboard-20261204/` gồm before.png,
summary-before.png, summary-411.png, summary-360-font115.png, keyboard-411.png,
keyboard-360-font115.png. Giữ đúng 6 ảnh phục vụ đối chiếu; screenshot tạm trên /sdcard
do lượt này tạo đã xóa sau pull, không xóa media/database/cache khác.
C trước 3.03GiB, sau 2.90GiB; D trước 38.37GiB, sau 38.36GiB (biến động toàn máy).
Login WIP 4 file giữ nguyên SHA256; untracked/artifacts khác bảo toàn. Commit chỉ
field-review, SafeAreaScreen, test liên quan và mục worklog này; không push.

## 12. Một thao tác tải toàn bộ ảnh bằng chứng — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main 3fd27934f0193367d1e01e6bffdd91a80937015b.
BE readonly pin 3886427274263c0531af23291e01d7154faa08a8. Owner yêu cầu chụp nhiều
ảnh rồi tải một lượt và bỏ nút tải riêng ở từng ảnh, giữ bước gửi hồ sơ riêng.

- Bỏ “Tải ảnh này lên”; chỉ còn “Tải tất cả ảnh” trong khối bằng chứng ở luồng
  NORMAL/CONDITIONAL_FT phù hợp. Hiện số ảnh đã xác minh và ảnh đang tải.
- Gọi tuần tự uploader uploadFieldCapture hiện có vì các ảnh dùng chung durable
  draft revision. Bỏ qua ảnh verified và ảnh đã hủy CONFIRMED; ảnh hủy giữ trên máy,
  có thông báo riêng, không tự tải lại. Lỗi dừng lượt; bấm lại tiếp tục ảnh chưa verified.
- Giữ busy/double-tap, read-only, signed, offline, frozen và capture guards. Kiểm
  session trước/sau từng ảnh; cancel sequence chặn chạy sang ảnh kế tiếp cả khi
  cancel readback hoàn tất trước promise upload. Cancel chưa đối soát khóa lượt mới.
- Không đổi API/uploader/hash/MediaVault/journal/idempotency/receipt/security hoặc
  submit. BE UploadsController tạo session cho từng file, complete rồi readback
  trạng thái VERIFIED; không cần endpoint bulk. MEASURE_ONLY/signed dùng luồng cũ.
- Runtime phát hiện câu success ban đầu bị notice helper nhận thành error; thêm
  assertion RED rồi sửa copy thành “Ảnh đã được máy chủ xác minh…” để banner xanh
  đúng trạng thái. Không sửa helper hoặc dùng copy che lỗi tải ảnh.

### Verify / review

- RED trước implementation: 4 test FAIL đúng phần batch chưa có. Sau sửa:
  `node --test tests/crew-field-feedback-state.test.cjs tests/master-crew-cancel.test.cjs`:
  37/37 PASS (27 screen + 10 uploader/cancel tests). Bao phủ tuần tự, skip verified,
  retry sau lỗi ảnh thứ hai, double tap, cancel race, session switch và mode guards.
- Sau sửa success copy cuối, chạy đúng delta:
  `node --test --test-name-pattern='FIELD (one group|group error|confirmed cancelled)' tests/crew-field-feedback-state.test.cjs`:
  3/3 PASS; có assertion notice tone success. Không cộng thành 40 test riêng.
- `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`: exit0
  trên source cuối. Scoped diff/privacy review và git diff --check PASS.
  Full regression NOT_RUN theo ràng buộc owner về tài nguyên; không native build.
- Android14 Dev Client + Metro8081, emulator-5554, fixture sandbox 32838773
  (QA Fast Track 03). Trước sửa có các nút tải riêng; sau sửa một nút chung khi
  1/3 verified, quan sát ảnh2 rồi ảnh3 xác minh thành 3/3; lượt sau runtime hiển thị
  4/4 và banner success “Hồ sơ chưa được gửi”. Các lượt tải do owner thao tác;
  agent quan sát tiến trình, không nhận là agent tự bấm. Không nộp hồ sơ.
- Metro network capture không trả request trong lượt quan sát: không claim độc lập
  HTTP status/receipt từ công cụ network. Runtime VERIFIED và logic tests là hai trục
  evidence riêng; không dùng mock tests để thay Android evidence.
- Kiểm screenshot 411dp/font1.0 và 360dp/font1.15: trạng thái, card, count, nút chụp
  và bottom navigation không chồng/cắt chữ. Restore wm size reset = 1440x3120,
  density560/fontScale1.0 đã đọc lại. Không thao tác OPPO/iPhone, không claim
  Android9 physical PASS. NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence không stage trong `.cache/crew-photo-batch-20261204/`: before.png,
ready-411.png, verified-411.png, verified-360-font115.png (4 ảnh khoảng 2MiB).
Giữ để đối chiếu UI trước/sau; không tạo video/APK/source copy. Screenshot tạm
/sdcard/crew-photo-batch-*.png do lượt này tạo đã xóa đúng file sau pull;
không cleanup media/database/cache khác. C trước 2.86GiB, sau 2.70GiB;
D trước 38.36GiB, sau 38.36GiB (biến động toàn máy, không phải cleanup).
Login WIP 4 file giữ nguyên SHA256; untracked/artifacts khác bảo toàn.
Commit chỉ field-review, regression test liên quan và mục worklog này; không push.

## 13. Vuốt đóng banner hồ sơ hiện trường — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main 0d81f0f6cd0765257fd6faf8365da9ea6665575f.
Owner yêu cầu vuốt trái/phải để đóng banner thông báo đã cập nhật.

- FieldNotice dùng PanResponder sẵn có của React Native. Chỉ nhận gesture ngang
  rõ ràng (>12dp và lớn hơn dọc 1.5 lần); release >=48dp theo cả hai hướng mới đóng.
  Chạm ngắn, cuộn dọc, gesture bị ngắt không đóng. Không thêm animation/dependency.
- Có nút MaterialIcons close, vùng chạm 48dp và nhãn “Đóng thông báo” để thay thế
  gesture; giữ nút mở chi tiết, live region và hỗ trợ accessibility escape.
- Dismiss chỉ giữ trong state trình bày của banner, không xóa notice/result/draft,
  không thay upload/gửi hồ sơ, dữ liệu server hay recovery. Áp dụng cả FieldNotice
  trong modal vị trí đang dùng cùng component; không đổi các loại toast khác.
- Runtime phát hiện thông báo mới có cùng câu chữ chưa xuất hiện lại sau dismiss.
  Thêm notice revision theo từng sự kiện setNotice; banner mới hiện lại kể cả khi
  nội dung giống lần trước, còn rerender thông thường không tự mở banner đã đóng.

### Verify / review

- Test RED: thiếu swipe/close đúng yêu cầu; thêm RED riêng cho sự kiện mới cùng câu
  chữ, sau đó sửa. `node --test tests/crew-field-feedback-state.test.cjs`: 31/31 PASS.
  Bao phủ hai hướng vuốt, short/vertical/interrupted gestures, close không đổi model,
  event mới và giữ các tests batch upload/cancel/session/read-only đã có.
- Thêm assertion caller phát notice revision mới khi lưu lại cùng nội dung:
  `node --test --test-name-pattern='FIELD saving measurements' tests/crew-field-feedback-state.test.cjs`:
  1/1 PASS (delta của suite trên, không cộng thành 32 tests riêng).
- TypeScript source cuối: `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`
  exit0. Scoped diff/privacy review, git diff --check PASS. Không full regression/build
  theo ràng buộc owner về tài nguyên và phạm vi presentation.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, fixture 32838773: dùng Lưu nháp
  số đo không sửa giá trị 5cm để phát banner thật; vuốt phải đóng, vuốt trái đóng,
  lưu lại cùng nội dung hiện banner mới. Nút đóng hoạt động ở 360dp/font1.15.
  Không gửi hồ sơ hoặc upload thêm ảnh; không dùng mock thay chứng minh Android.
- Kiểm screenshot 411dp/font1.0 và 360dp/font1.15: banner/close đọc được, không cắt
  hoặc chồng. Đã restore size1440x3120/density560/fontScale1.0 và đọc lại.
  Không thao tác OPPO; Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence giữ đúng 3 ảnh khoảng 1.5MiB trong `.cache/crew-photo-batch-20261204/`:
notice-before.png, notice-dismissed.png, notice-360-font115.png. Tái dùng folder
evidence hiện có, không tạo report/source copy/APK/video; screenshot tạm của lượt này
trên /sdcard đã xóa đúng file sau pull. Không xóa dữ liệu/cache khác.
C trước 2.64GiB, sau 2.63GiB; D trước/sau 38.36GiB (biến động toàn máy).
Login WIP 4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
field-review, test liên quan và mục worklog này; không push.

## 14. Gom thông tin theo dõi thi công — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main cee5ef0c60fb3b1e97731507264ba8581e8d4238.
Scope: presentation trong NormalRepairBootstrap ở wo-detail; không đổi field-review
hoặc triển khai đề xuất tách danh sách ảnh sang màn riêng khi owner chưa chốt.

- Bỏ hai ô thống kê rời, đưa số đo đã lưu và ảnh BEFORE đã xác minh vào hàng mở
  hồ sơ hiện có. Giữ filter không tính AFTER và guard/route/handler hiện hành.
- Đưa cảnh báo thiếu dữ liệu lên trước nút gửi, tách tên số đo khỏi nội dung lỗi;
  nút Mở số đo/ảnh căn trái, giữ vùng chạm 48dp và feedback/params hiện có.
- Bỏ card lồng ngoài eligibility, dùng divider và câu hướng dẫn ngắn. Không đổi
  điều kiện server, API, start/finish, journal, upload hoặc security.

### Verify / review

- Test mới RED trước sửa source vì hàng mở hồ sơ chưa có count. Sau sửa:
  `node --test tests/crew-c3-detail.test.cjs tests/crew-reassessment-presentation.test.cjs tests/crew-eligibility-presentation.test.cjs tests/crew-fasttrack-editor-policy.test.cjs`:
  22/22 PASS, exit0. Bao phủ count không lấy AFTER, cảnh báo trước CTA, route sửa
  số đo, mutation0 khi thiếu dụng cụ/phương pháp, reassessment và recovery guards.
- `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`: exit0
  trên source cuối. Tái dùng kết quả này, source/tests không sửa sau lượt chạy.
  Scoped diff/privacy review và git diff --check PASS. Không full regression/build
  theo ràng buộc owner về tài nguyên; không dùng Node tests thay nghiệm thu Android.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, fixture sandbox 32838773:
  hàng hồ sơ hiển thị 1 số đo/4 ảnh đã xác minh; bấm Gửi đánh giá trước sửa phát
  validation thật do thiếu dụng cụ/phương pháp đo, không nộp hồ sơ. Cảnh báo và
  nút sửa hiện trước CTA; mở số đo trở về hồ sơ. Không claim runtime tự mở editor;
  test xác minh sampleId và validation params riêng.
- Screenshot 411dp/font1.0 và 360dp/font1.15: các hàng, cảnh báo, CTA, eligibility
  và bottom navigation không chồng/cắt chữ; cấu hình compact cho phép wrap tự nhiên.
  Đã restore và đọc lại size1440x3120/density560/fontScale1.0. Không thao tác OPPO;
  Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence giữ 3 ảnh trong `.cache/crew-progress-polish-20261204/`: before.png,
after-411.png, after-360-font115.png (khoảng 1.64MiB), đã mở kiểm tra ảnh lưu.
Không tạo APK/video/source copy; screenshot tạm /sdcard/crew-progress-polish.png
được xóa đúng file sau pull. Không cleanup dữ liệu hoặc artifact khác.
C trước 2.43GiB, sau 2.34GiB; D trước/sau 38.36GiB (biến động toàn máy).
Login WIP 4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
wo-detail, crew-c3-detail test và mục worklog này; không push.

## 15. Tách màn Ảnh bằng chứng — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main ffdf218201497834b0a391fc083ef4c2ee425e0b.
Owner duyệt tách danh sách ảnh khỏi Hồ sơ hiện trường và yêu cầu Chụp / chọn ảnh
có hình thức nút bấm rõ ràng. BE đối chiếu read-only tại
3886427274263c0531af23291e01d7154faa08a8 (UploadsController/UploadSessionResponseDto).

- Hồ sơ chỉ giữ hàng Mở ảnh bằng chứng, count xác minh thực và chevron. Danh sách,
  tải tất cả và chụp ảnh nằm trong màn fullScreen riêng dùng cùng draft hiện hành.
- Chụp / chọn ảnh dùng warm secondary button viền cam, MaterialIcons, vùng chạm
  tối thiểu 48dp. Đưa action lên trước danh sách; không thêm thư viện hoặc route mới.
- Đóng overlay trước camera, chỉ mở lại sau focus trong cùng field context/session;
  rời hồ sơ sang route khác đóng overlay. Giữ số đo trước camera như luồng cũ.
- Notice nằm trong màn ảnh; back không ẩn tiến trình đang chạy. Giữ uploader tuần tự,
  skip verified, cancel/reconcile/delete confirmation và signed/read-only guards.
  Không đổi API, journal, bảo mật hoặc tự gửi hồ sơ sau tải ảnh. Safe-area bottom
  dùng insets của provider trong modal, không cộng padding bottom navigation.

### Verify / review

- Tests mới RED trước sửa vì chưa có summary/màn riêng. Lượt
  `node --test tests/crew-field-feedback-state.test.cjs tests/master-crew-cancel.test.cjs`:
  43/44 PASS; test cancel-delete cũ coi mọi modal là confirmation nên FAIL khi màn ảnh
  còn mở. Sửa assertion phân biệt fullScreen với confirmation, vẫn kiểm draft không đổi.
- Sau sửa và bổ sung focus/secondary-button assertions, delta cuối:
  `node --test --test-name-pattern='FIELD camera|FIELD photo removal|FIELD one group action|FIELD dossier|FIELD leaving' tests/crew-field-feedback-state.test.cjs`:
  7/7 PASS, exit0. Bao phủ back, camera/session, rời route, cancel delete, batch busy,
  notice hiện đúng màn, reentry không upload lại. Tái dùng các ca không đổi của lượt
  suite trước; không diễn giải đây là một lượt chạy toàn suite PASS.
- Source cuối: `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`
  exit0. Scoped source/privacy review, MaterialIcons scan và git diff --check PASS.
  Không full regression/build theo owner; Node tests không thay Android evidence.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, fixture sandbox 32838773:
  hồ sơ summary 4/4, mở màn ảnh, Chụp / chọn ảnh mở camera, đóng camera quay lại đúng
  màn ảnh sau load; 4 ảnh verified và số đo 5cm giữ nguyên. Trang cá nhân mở đúng,
  không bị overlay che; back trở về hồ sơ. Thông tin ảnh mở/đóng đúng trên fullScreen.
- Kiểm 411dp/font1.0 và 360dp/font1.15: header, nút, photo rows, summary, CTA và
  bottom navigation không chồng/cắt; scroll tới CTA. Không tạo/xóa/upload ảnh hoặc
  gửi hồ sơ mới trong lượt Android này; không claim runtime delete/upload mới PASS.
  Đã restore và đọc lại size1440x3120/density560/fontScale1.0. Không thao tác OPPO;
  Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence giữ 5 ảnh (~2.49MiB) tại `.cache/crew-evidence-screen-20261204/`:
before.png, dossier-411.png, evidence-411.png, dossier-360-font115.png,
evidence-360-font115.png. Đã mở kiểm ảnh lưu; giữ để đối chiếu trước/sau và hai
viewport. Screenshot tạm /sdcard/crew-evidence-screen.png đã xóa đúng file sau pull.
Không tạo APK/video/source copy; không cleanup dữ liệu/cache/artifact khác.
C trước 2.39GiB, sau 2.07GiB; D trước/sau 38.36GiB (biến động toàn máy).
Login WIP 4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
field-review, crew-field-feedback-state test và mục worklog này; không push.

## 18. Đưa Tải thêm lên đầu và rút gọn Trang chủ

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main
63ada4d67f929322af10091b339474e13a5726a1. Owner yêu cầu đưa Tải thêm lên
đầu danh sách, bỏ ô tải lại riêng và giảm thông tin rối trên Trang chủ.

- Đưa CrewInboxState presentation home ngay dưới tiêu đề, trước các task card;
  không còn phải cuộn qua 45 nhiệm vụ để tải trang tiếp theo. Theo review cuối
  của owner, tiêu đề là Nhiệm vụ được giao; thống kê phía trên giữ nhãn trạng thái.
- Home bỏ ô refresh, timestamp dài và khối Đã tải hết nhiệm vụ; hết trang thì
  không render panel rỗng. Giữ loading, stale/error/empty, callback phân trang,
  busy/disabled. Default/tasks presentation giữ refresh và thông tin hiện có.
- Không đổi API, filter, counts, routes, quyền hoặc dữ liệu/offline. Giữ Roboto,
  MaterialIcons, tokens và vùng chạm tối thiểu 48dp.

### Verify / review

- Regression mới RED trước source, GREEN sau sửa. Source cuối chạy
  `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit` exit0;
  `node --test tests/crew-home-motion.test.cjs tests/crew-taste-tasks-presentation.test.cjs tests/crew-ui-restore.test.cjs`:
  37/37 PASS, exit0. Bao phủ vị trí controls trước 45 cards ở 411/1.0,
  360/1.15, 320/1.3; pagination/busy và các presentation khác.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, Synthetic crew-a:
  bấm Tải thêm thật từ 50 lên 95 nhiệm vụ (45/5 thành 87/8 chưa hoàn thành/
  hoàn thành), nút busy rồi biến mất khi hết trang; task card nối ngay dưới
  tiêu đề, không còn refresh/timestamp/end block. Không mutation hoặc clear data.
  Xem tất cả mở đúng màn Công việc; quay về Trang chủ giữ 95 nhiệm vụ.
- Kiểm 411dp/font1.0 và 360dp/font1.15: heading/CTA/card/bottom navigation không
  chồng hoặc cắt bất thường; scroll hoạt động. Đã restore và đọc lại
  size1440x3120/density560/fontScale1.0. Không thao tác OPPO;
  Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.
- Review diff/source/test và privacy/secret check trong diff; runtime icon/UD-06
  scan không có match. git diff --check PASS. Không chạy full regression hoặc
  native build theo ràng buộc owner; không dùng Node thay Android evidence.

Evidence giữ đúng 3 PNG (3,082,412 bytes, khoảng 2.94MiB) tại
`.cache/crew-home-load-more-20261205/`: before.png, after-411.png,
after-360-font115.png; đã mở kiểm hai ảnh sau lưu. Giữ để đối chiếu lỗi trước
sửa và hai viewport. Screenshot tạm /sdcard/crew-home-final.png đã xóa sau pull.
Không tạo APK/video/source copy, không xóa dữ liệu/artifact khác.
C trước 2.70GiB, sau 4.55GiB; D trước/sau 38.35GiB (biến động toàn máy,
không phải dung lượng do task này dọn).
Login WIP4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
home, tasks, hai test liên quan và mục worklog này; không push.

## 16. Làm rõ thống kê hồ sơ hoàn tất — owner 04/12/2026

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main
62cc52312def28b0e0cf2a9f6591f225b2a3deee. Owner gửi hai ảnh yêu cầu các ô
số đo/ảnh biểu thị rõ hơn; áp dụng Product Design và Expo trong scope closeout.
BE tham chiếu read-only giữ pin 3886427274263c0531af23291e01d7154faa08a8.

- Ba ô có MaterialIcons, số lớn, nhãn rõ và accessible count. Giữ nguyên nguồn
  đếm: số đo trong bản lưu; ảnh đúng BEFORE/AFTER, verified và có upload.fileId.
  Thêm chú thích ảnh chỉ tính khi đã xác minh; badge Trên máy/Đã gửi theo state cũ.
- Chi tiết bản lưu có icon và pressed state; giữ collapsed/toggle. Nút Xem số đo
  và ảnh dùng warm secondary đầy chiều ngang, icon perm-media và handler cũ.
- Chỉ sửa trình bày và accessibility trong wo-detail; không đổi API, authority,
  claim/start/finish/submit, uploader, journal hoặc dữ liệu. Không thêm package.

### Verify / review

- Test mới RED trước source vì thiếu accessible labels. Sau sửa chạy
  `node --test --test-name-pattern='Crew closeout|Crew mounted closeout' tests/crew-flow-recovery.test.cjs`:
  4/4 PASS, exit0. Bao phủ nhóm CTA, disclosure, verified counts không lấy ảnh
  thiếu fileId/chưa verified, secondary navigation và mutation0.
- Source cuối: `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit`
  exit0. Review diff source/test, privacy và git diff --check PASS. Scan runtime
  app/src cho bộ icon khác và tiền/định mức: không có match (rg exit1).
  Không full regression/build theo ràng buộc owner; tái dùng evidence trước cho
  luồng nghiệp vụ không thay đổi, không coi targeted tests là full regression.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, fixture sandbox 32838773:
  thống kê 1 số đo/4 ảnh trước/0 ảnh sau đúng bản lưu. Mở/đóng Chi tiết bản lưu;
  mở Xem số đo và ảnh đến field-review (editor số đo đang mở), back đóng editor
  về hồ sơ hiện trường rồi về closeout; số đo 5cm và các count giữ nguyên.
  Không chụp/xóa/upload ảnh, claim hoặc gửi hồ sơ trong lượt kiểm này. Khi back
  editor có notice lưu nháp cục bộ theo luồng hiện hành; không nhập giá trị mới.
- Kiểm 411dp/font1.0 và 360dp/font1.15: ba ô cùng hàng, label không cắt/chồng,
  disclosure/secondary CTA và bottom navigation rõ; scroll tới cuối được.
  Đã restore và đọc lại size1440x3120/density560/fontScale1.0. Không thao tác OPPO;
  Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence giữ đúng 3 ảnh (~1.53MiB) tại `.cache/crew-closeout-polish-20261204/`:
before.png, after-411.png, after-360-font115.png; đã mở kiểm ảnh sau lưu.
Screenshot tạm /sdcard/crew-closeout-polish.png đã xóa đúng file sau pull.
Không tạo APK/video/source copy; không xóa dữ liệu hay artifact khác.
C trước 2.08GiB, sau 2.09GiB; D trước/sau 38.35GiB (biến động toàn máy).
Login WIP 4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
wo-detail, crew-flow-recovery test và mục worklog này; không push.

## 17. Khôi phục tải ảnh sau sửa và chia nhóm bằng chứng

Mode IMPLEMENT_AND_SELF_REVIEW; baseline main
e842b7947592a65dfc85685308215ee76005c485. Owner yêu cầu có chỗ tải ảnh và
chia rõ ảnh trước/sau sửa. BE đối chiếu read-only tại
3886427274263c0531af23291e01d7154faa08a8: UploadsController và UploadService
kiểm actor/purpose BEFORE/AFTER/MEASUREMENT. FE uploader giữ kiểm PostRepair,
repairClaim, ownership, journal, session và cancel/reconcile hiện hành.

- Root cause: photoUploadAvailable dùng normalMeasurement, trong khi biến này
  loại draft có repairClaim; vì vậy ảnh AFTER có thật nhưng không hiện nút tải.
  Cho NORMAL/CONDITIONAL_FT có claim dùng cùng uploader; vẫn chặn signed,
  supplement, read-only, frozen, captureBlock, busy và cancel pending.
- Nhóm theo purpose thật: Ảnh trước sửa, Ảnh sau sửa, Ảnh đo kiểm; giữ nguyên
  capture id, purpose, thứ tự dữ liệu và index gốc khi thao tác. Nhóm trống không
  tự tạo ảnh. Không thêm action tải từng ảnh.
- Một nút Tải tất cả ảnh ở footer ngoài ScrollView; hiện count xác minh và nhắc
  gửi hồ sơ ở màn trước. Giữ MaterialIcons/tokens, vùng chạm 48dp và safe area.
  Không đổi API, dữ liệu, uploader hoặc tự submit hồ sơ sau khi tải.

### Verify / review

- Hai test nhóm RED trước source, sau sửa GREEN. Source cuối chạy
  `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit` exit0;
  `node --test tests/crew-field-feedback-state.test.cjs`: 37/37 PASS.
- Sau đó thêm guard test và tham số harness; lượt đầu FAIL vì test cố mở màn ảnh
  khi entry bị guard ẩn. Sửa test chỉ mở entry nếu có, không sửa source để ép PASS.
  `node --test --test-name-pattern='FIELD repair upload keeps' tests/crew-field-feedback-state.test.cjs`:
  1/1 PASS, kiểm 10 trường hợp cho NORMAL/CONDITIONAL_FT và các guard liên quan.
  Không diễn giải 37+1 là một lượt full suite 38 tests.
- `node --test --test-name-pattern='T06C AFTER upload|T06C claim wrong-owner' tests/t06c.test.cjs`:
  2/2 PASS. Review diff/source/test, runtime icon/UD-06 scan và git diff --check
  PASS. Không full regression/build theo owner; không dùng Node thay Android.
- Pixel emulator-5554 Android14 Dev Client/Metro8081, fixture riêng sandbox
  32838773 (QA Fast Track 03): giữ 4 BEFORE verified và 2 AFTER pending của owner.
  Hot refresh gặp ANR khi RAM khả dụng khoảng 480MB; Wait không hết nên chỉ đóng
  DevClient rồi mở lại, không clear data. Sáu ảnh và số đo 5cm giữ nguyên.
- Android thực: nhóm BEFORE/AFTER đúng, footer nhìn thấy ở đầu/cuối danh sách.
  Bấm Tải tất cả ảnh tải thật hai AFTER tuần tự, bỏ qua bốn BEFORE verified;
  qua trạng thái tải/kiểm tra đến máy chủ xác minh 6/6. Back về hồ sơ có count6/6,
  vẫn Chưa có hồ sơ đã gửi và nút Gửi hồ sơ đo kiểm sau sửa; mở lại màn ảnh vẫn6/6.
  Không bấm gửi hồ sơ, không tạo/xóa ảnh hoặc thay claim trong lượt này.
- Kiểm 411dp/font1.0 và 360dp/font1.15: nhóm, footer, scroll và nút không chồng/cắt.
  Đã restore và đọc lại size1440x3120/density560/fontScale1.0. Không thao tác OPPO;
  Android9 physical NOT_RUN; NATIVE_ACCEPTANCE_VERIFIED=false.

Evidence giữ 4 PNG (~1.82MiB) tại `.cache/crew-evidence-groups-20261205/`:
before.png, after-411.png, after-360-font115.png, upload-verified.png; đã mở kiểm
ảnh lưu. Giữ để chứng minh lỗi trước sửa, hai viewport và kết quả tải thật.
Screenshot tạm /sdcard/crew-evidence-groups.png được xóa đúng file sau mỗi pull.
Không tạo APK/video/source copy, không xóa dữ liệu/cache/artifact khác.
C trước/sau 2.07GiB; D trước/sau38.35GiB (biến động toàn máy).
Login WIP4 file giữ nguyên SHA256; untracked khác bảo toàn. Commit local chỉ
field-review, crew-field-feedback-state test và mục worklog này; không push.
