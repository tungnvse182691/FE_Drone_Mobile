# 08. Kiểm thử và nghiệm thu

> Cập nhật 14/12/2026. [Baseline/authority và nhãn kiểm chứng](00-README.md#1-baseline-và-authority). Gồm evidence lịch sử và lượt Login closeout/Reporter logo trên Dev Client hiện có; không build APK hoặc thay Docker. **NATIVE_ACCEPTANCE_VERIFIED=false**.

## 1. Các tầng kiểm chứng và gate

| Tầng | Công cụ/lệnh phù hợp | Chứng minh và giới hạn |
| --- | --- | --- |
| Source | Git tại SHA, controller/DTO/guard, caller và routes | `SOURCE_VERIFIED`; không chứng minh server đang deploy hoặc UI đã chạy. |
| TypeScript/host | `node node_modules/typescript/bin/tsc --noEmit`, JVM/Node/.NET harness | `HOST_TEST_VERIFIED`; interop vector không thay key custody trên thiết bị. Heap/concurrency phải theo tài nguyên đã đo. |
| Targeted logic | `node --test --test-concurrency=1 tests/<suite>.test.cjs` | `LOGIC_TESTED` trong suite và fixture ghi rõ; không thay HTTP, native hoặc toàn bộ regression. |
| Full regression | Lệnh thực tế và output của từng checkpoint bên dưới | Kết quả của đúng tree/source và WIP lúc chạy. Không cộng kết quả focused vào full run để tạo tổng PASS mới. |
| HTTP/readback | API thật, actor/fixture hợp lệ, status/code/header và GET receipt/resource | `HTTP_VERIFIED`; batch 200 không thay durable ACK từng item, complete không thay file VERIFIED. |
| Android | Dev Client/APK có source/native phù hợp, Metro/Docker khi cần, screenshot, restart/recovery | `ANDROID_E2E_VERIFIED` cho đúng ca/thiết bị/API level; Pixel emulator không chứng minh OPPO/iPhone physical. |
| Native | Probe/build/key lifecycle trên đúng thiết bị, interop BE và custody qua restart | Ghi theo từng ca, không mở gate production bằng QA software mode, SQLCipher smoke hoặc font/icon fix. |
| Markdown thuần | Cấu trúc, link/anchor, SHA, invariants, Mermaid, UTF-8, privacy và diff | Không chạy TypeScript/full regression/emulator/build chỉ để cập nhật tài liệu. |

Dùng thống nhất `SOURCE_VERIFIED`, `LOGIC_TESTED`, `HOST_TEST_VERIFIED`, `HTTP_VERIFIED`, `ANDROID_E2E_VERIFIED`, `NOT_VERIFIED`, `NOT_RUN`, `OUT_OF_SCOPE` như [00](00-README.md#2-nhãn-kiểm-chứng-thống-nhất). Nêu PASS/FAIL của ca bên cạnh nhãn; không có một nhãn chung suy ra mọi tầng đều đạt.

Checkpoint runtime theo [review gate](../../skills/code-review/SKILL.md): kiểm diff/allowlist, TypeScript và suites bị ảnh hưởng, quyền/precondition/identity, replay/recovery và receipt/readback khi có ghi dữ liệu; UI cần ảnh Android trước/sau. Tái dùng evidence còn hiệu lực và ghi gate chưa chạy thay vì lặp full suite vô ích.

## 2. Regression và focused tests theo checkpoint

| Checkpoint/source | Kết quả đã thực thi | Phạm vi, nguồn và giới hạn |
| --- | --- | --- |
| Time Anchor 30/11 | Full **2550/2551**; follow-up **3/3** và **81/81** PASS | Không chạy lại full sau đổi expectation. [Worklog](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md). |
| Operator video-only 30/11 | Full **2559/2559 PASS** tại checkpoint đó | Evidence lịch sử, không phải kết quả main hiện tại. [Worklog](../worklogs/OPERATOR-LOCAL-UI-VIDEO-ONLY-20261130.md). |
| Reporter OTP 96bc819 | TypeScript exit 0; **114** targeted PASS trên sáu suite | Full `NOT_RUN` tại task OTP. [OTP contract sync](../worklogs/REPORTER-OTP-CONTRACT-SYNC-20261202.md). |
| Reporter Terrain, baseline 2f26751 + diff đã commit | Focused **120/120**; full **2620 / 2610 PASS / 10 FAIL**; follow-up **42/42 PASS** sửa sáu failure Reporter | Không chạy full lần hai; bốn lỗi Login WIP còn ở lượt đó. [Reporter worklog](../worklogs/REPORTER-TERRAIN-UI-20261203.md). |
| Crew Terrain và follow-up | **322/322**, **49/49**, adaptive **50/50**, vị trí/số đo **24/24**, feedback **20/20** PASS; TypeScript exit 0 ở các checkpoint ghi trong worklog | Là các focused runs khác nhau, không cộng thành full regression. [Crew worklog](../worklogs/CREW-TERRAIN-UI-20261203.md). |
| Operator Terrain, source 2ee5c67, test closeout 4eca42c | Full lịch sử **2638 tests / 2605 PASS / 33 FAIL**, exit 1; sau sửa harness/assertions Operator, focused **100/100 PASS**, exit 0 | **28 failure Operator** đã xử lý tại lượt đó; năm failure Crew/Login được đóng trong closeout 05/12 bên dưới. Không suy lại tổng full lịch sử. [Operator worklog](../worklogs/OPERATOR-TERRAIN-UI-20261204.md#quality-gates-và-failures-còn-lại). |
| Hai CTA Operator e67d081 | TypeScript exit 0; focused **39/39 PASS**, exit 0; Android hai cấu hình | Chỉ typography hai CTA detail; giữ kết quả full và giới hạn trên. [Follow-up](../worklogs/OPERATOR-TERRAIN-UI-20261204.md#owner-feedback--tăng-chữ-hai-cta-chi-tiết-nhiệm-vụ). |
| Login closeout 05/12: baseline 67e5eaa + diff sau đó commit 930097f/552bb9c/e211b9b | TypeScript exit 0; focused **161/161 PASS**; full **2699 tests / 2690 PASS / 9 FAIL**, exit 1, 778620.99ms; affected recheck **63/63 PASS**, exit 0 | Full chỉ chạy một lần. Chín failure là một expectation wrapper FastTrack, hai ca Crew chưa mở modal ảnh và sáu ca viewer Operator dùng dấu thập phân cũ. Sửa đúng harness/assertion rồi chạy bốn suite bị ảnh hưởng; giữ guard/no-dispatch/save-before-navigation/lease/dispose/session assertions. Không gọi đây là full 2699/2699 PASS hoặc cộng focused vào full. Hai cấu hình Reporter bổ sung sau full nằm trong affected run. |

Lệnh full gần nhất trên PowerShell: đặt `$env:NODE_OPTIONS='--max-old-space-size=384'`, sau đó `node --test --test-concurrency=1 --test-reporter=tap tests/*.test.cjs`. Output local: `.cache/login-closeout-20261205/full-regression.tap`. Lượt full Operator cũ còn tại `.cache/operator-terrain-implementation-20261204/final-regression.tap`, chỉ là lịch sử.

Lệnh focused sửa 28 failure: `node --max-old-space-size=384 --test --test-concurrency=1 tests/h01c.test.cjs tests/operator-ui06-crew.test.cjs tests/package6-drone-journal.test.cjs tests/operator-ui05.test.cjs`. Output local cùng thư mục: `ui05-affected.tap`. Harness dùng tokens thật, bổ sung exports/hook/platform thiếu và sửa assertion UI cũ; giữ assertions quyền, session, GET/no-dispatch, journal/replay/double-submit.

Năm failure của full Operator cũ đã xử lý trong focused **161/161 PASS** ngày 05/12:

- [crew-offline-field.test.cjs](../../tests/crew-offline-field.test.cjs): assertion không phân biệt hoa/thường cho copy `Chưa gửi tới máy chủ.`, giữ kiểm explicit tap/double tap/no premature ACK.
- [fix01-ui.test.cjs](../../tests/fix01-ui.test.cjs): xác định logo bằng accessibility label, kiểm 112dp/contain và scroll flexGrow; giữ nghiệp vụ khôi phục nháp.
- [t02.test.cjs](../../tests/t02.test.cjs): bổ sung native dimensions và boundary stubs cho Cinematic field/motion/assets/StatusBar; giữ assertions auth/API. Native field và motion được kiểm riêng tại [cinematic-login.test.cjs](../../tests/cinematic-login.test.cjs).

Lệnh focused closeout: `node --max-old-space-size=256 --test --test-concurrency=1` với `cinematic-login`, `login-ui01`, `package45-auth`, `t02`, `fix01-ui`, `crew-offline-field` (tên file đều có hậu tố `.test.cjs`). Affected recheck dùng `crew-fasttrack-editor-policy`, `crew-flow-recovery`, `operator-video-viewer`, `reporter-terrain-ui`. TypeScript cuối dùng `node --max-old-space-size=768 node_modules/typescript/bin/tsc --noEmit`; 320MB trước đó bị OOM, không phải lỗi type. Logs: `focused.tap`, `affected.tap`, `typecheck-final.log` trong thư mục closeout. Source liên quan không đổi sau kiểm.

Inventory trước/sau: **220 → 221** file `.test.cjs` (thêm suite Cinematic cần thiết); **0 test/helper bị xóa hoặc hợp nhất**. Không tìm thấy test trùng hoàn toàn đủ căn cứ xóa; tám helper còn caller. Assertions nghiệp vụ/auth/permissions/contracts/offline/recovery/journal/Vault được giữ; không dùng số test để suy nghiệm thu native.

## 3. Ma trận nghiệm thu chức năng

| Capability | FE / BE / thiết bị tại lượt chạy | Evidence đã có | Giới hạn còn giữ |
| --- | --- | --- | --- |
| OTP đăng ký và expired Pending recovery | FE 96bc819; Docker 3886427; Pixel 6 Pro Android 14/API 34, Dev Client debug x86_64, Metro 8081/API 18181 | `HOST_TEST_VERIFIED`, `LOGIC_TESTED`, `HTTP_VERIFIED`, `ANDROID_E2E_VERIFIED`: register→Mailpit→hai countdown→mã sai→resend/deadline mới→background/foreground 27 giây→expiry tự nhiên→đăng ký lại đúng thông tin ban đầu→verify vào Reporter. [OTP worklog](../worklogs/REPORTER-OTP-CONTRACT-SYNC-20261202.md) | not-found/consumed/attempts exceeded có HTTP, chưa đủ từng trạng thái Pixel. Process death exact replay, mất mạng/chạm đúp trên Pixel chưa nghiệm thu. SMTP503 và exact verify replay sau expiry chỉ có source/BE controlled-clock tests, chưa HTTP riêng. |
| Auth recovery/role alignment | b7a3000; BE local pin theo worklog | Đã phân biệt Reporter reset và tài khoản nội bộ, back/reopen OTP trong tiến trình, must-change-password/role guard. [Worklog](../worklogs/AUTH-RECOVERY-AND-ROLE-ALIGNMENT-20261203.md) | Không có GET intent recovery sau process death; không persist password để thay contract. Gmail Ubuntu `NOT_VERIFIED`. |
| FastTrack số đo/ngưỡng | ff7458f; API-080/API-146; Docker sandbox local | `SOURCE_VERIFIED` và các targeted unit cases trong [policy tests](../../tests/crew-measurement-policy-guide.test.cjs), [instrument edit tests](../../tests/crew-field-instrument-edit.test.cjs): Area m²; DepressionDepth mm/cm/m; policy một/hai tiêu chí; nháp khác đơn vị; bảo toàn NORMAL/MEASURE_ONLY. [Commit unit fix](https://github.com/tungnvse182691/FE_Drone_Mobile/commit/ff7458f1fd5e455372b68869786e12abde22bbbc) | Không có worklog đã commit riêng cho unit closeout; không dùng ảnh BUG-01 trước sửa đơn vị để tuyên bố mọi đơn vị đã Android PASS. Evidence local BUG-01 được liệt kê ở mục 5. |
| NORMAL offline closeout + Time Anchor | Pixel API 34; Docker 57f5e28; QA fixture và provider của lượt 30/11 | `HTTP_VERIFIED`/`ANDROID_E2E_VERIFIED`: ký assessment/start/finish offline→sync/AFTER→PM ACCEPT/Reviewed→Supervisor Confirmed→Mobile readback/khóa hành động. Time Anchor qua đổi wall-clock, force-stop, reboot tăng BOOT_COUNT/fallback schema1. [Worklog](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md) | Kết quả `NORMAL_OFFLINE_CLOSEOUT_PASS`, `TIME_ANCHOR_ANDROID_PASS` chỉ áp dụng ca đã chạy; không phải production signer hoặc toàn bộ lịch sử. |
| FIELD MeasureOnly signed offline | d8bfaf5; Docker 3886427; Pixel API 34; QA provider | `HTTP_VERIFIED`/`ANDROID_E2E_VERIFIED`: nhận/bắt đầu offline, 2.5 cm + BEFORE, ký→admission/upload/sync→restart/readback. **FIELD_ACCEPT, FIELD_START, FIELD_SUBMISSION: COMMITTED và durableAcknowledgment=true**. [Crew evidence](../worklogs/CREW-TERRAIN-UI-20261203.md) | Readiness **INCOMPLETE / LOCATION_UNKNOWN** vì locationProof=null; không phải lỗi đồng bộ hoặc PM nghiệm thu. Không suy mọi contract cấm nộp thiếu vị trí. UNKNOWN choice đã bỏ ở 022c3d4, dữ liệu cũ vẫn thiếu proof. |
| Operator draft/Vault/manual resume | Pixel Android 14; Docker b891e88; fixture MP4 synthetic **7.915 byte**, 25/11 | `HTTP_VERIFIED`/`ANDROID_E2E_VERIFIED`: offline pick/save→force-stop→draft restored→online manual resume→VERIFIED→một dataset/readback/integrity PASSED. VERIFY_PENDING được continue bằng đọc lại, không reupload part. [Android review](../worklogs/OFFLINE-OPERATOR-ANDROID-20261125-review.md), [Vault review](../worklogs/OFFLINE-OPERATOR-VAULT-20261125-review.md) | Native emulator SOFTWARE, không phải hardware production. Không chứng minh video DJI lớn, mid-part interruption, background auto-sync hoặc mọi cold-start state. Nguồn plaintext còn giữ; không claim migration media toàn bộ. |
| Operator cold-read/cached task | Source/cache/journal và ca đọc local có phạm vi riêng | [Cold-read worklog](../worklogs/OPERATOR-OFFLINE-COLD-READ-20261115.md); Terrain OperatorLocalTasks `SOURCE_VERIFIED` + `LOGIC_TESTED` | Đợt Terrain chưa chuyển app offline/login gate để nghiệm thu LocalTasks runtime. Empty queue không chứng minh pipeline sync PASS. |
| OPPO pre-Terrain standalone | APK ARM64/hash tại07; source bàn giao b7a3000 + resolver ở lượt build; Android 9/API 28 | `ANDROID_E2E_VERIFIED` giới hạn cold start, Roboto/MaterialIcons,login ba role, background/force-stop/session,offline reopen/local draft SQLCipher + SecureStore, reconnect. [OPPO worklog](../worklogs/UBUNTU-APK-RELEASE-OPPO-ACCEPTANCE-20261203.md) | API 28 gửi ngoại tuyến fail closed. Không có Terrain mới, Gmail OTP thật hoặc production signed offline/Vault custody đầy đủ. MinIO 8443 timeout là quan sát lịch sử, chưa probe lại. |

Docker OTP mới có image SHA256 `659a5a0b671117e8ced75e1694a863bf31c06269154ea4cf0a94689e33ca49fb`; Swagger có `RegistrationIntentResponseDto.expiresAt: date-time`; HTTP register/resend/verify **202/202/200**. Đây là local Mailpit evidence, không chứng minh Gmail Ubuntu. Worklog ghi rõ source, health, rollback và dữ liệu sandbox giữ nguyên.

## 4. UI, responsive và acceptance thiết bị

| Nhóm | Implementation và kiểm trực tiếp | Chưa được kết luận |
| --- | --- | --- |
| Auth Warm Minimalism + Cinematic Login | Login `930097f`: đăng nhập hợp lệ vào Operator, sai mật khẩu có lỗi/CTA không nhảy, validation, hiện/ẩn mật khẩu, recovery Reporter/nội bộ, đăng ký và cổng Reporter; keyboard/scroll ở 411dp/1.0, 360dp/1.15 và 320dp/1.3. Background/foreground và OS animator scale 0 vẫn tiếp cận input/CTA; đã khôi phục density560/font1.0/animator setting ban đầu. OTP giữ evidence mục 3, không chạy lại | Dev Client Android 14/API34, Metro8081/API18181, fixture QA có sẵn; không nghiệm thu lại toàn auth/OTP hoặc APK/OPPO/iPhone. Reduced-motion hook/cleanup có unit proof; không claim benchmark. |
| Reporter Terrain | Bảy màn chính và shared capture/upload header đã source; Pixel Dev Client/API 18181, fixture sẵn có. Home/profile/report validation/keyboard ở 320dp/fontScale 1.3; Home 360dp/fontScale 1.3, 390/430dp/fontScale 1.0. [Worklog](../worklogs/REPORTER-TERRAIN-UI-20261203.md) | Không tạo report mới chỉ để chứng minh appearance. Không mở rộng kết quả sang mọi trạng thái lỗi/upload hoặc OPPO/iPhone. |
| Reporter logo e211b9b | Shared ReporterHeader dùng official logo/contain, nền kem 44dp và compact40dp/padding3; Home(hero) và track(inner) đã kiểm trực tiếp ở 411dp/1.0 và 360dp/1.15, có ảnh trước/sau. Caller có logo đều dùng shared header | Chỉ đổi logo/container; không đổi hero/layout/API, không tạo asset/component hoặc test suite mới. Không suy mọi màn Reporter đã được chạy lại trên Android. |
| Crew Terrain | 16 route source, các ca runtime/guarded states theo [worklog](../worklogs/CREW-TERRAIN-UI-20261203.md); so 411dp/fontScale 1.0 và 360dp/fontScale 1.15, thêm 320dp/fontScale 1.3 theo màn. Home/KPI, header, dock, forms, map/camera/sync; có ca offline mục 3 | Không đủ Android evidence mọi mutation state. “Sẵn sàng offline” phải đối chiếu gate thật, không phải quyền suy từ chip UI. |
| Operator Terrain | 10 route/17 demo đã source; UI01–04 và CTA e67d081 có Pixel screenshots. So 411dp/fontScale 1.0 và 360dp/fontScale 1.15; thêm Home/modal/keyboard 320dp/fontScale 1.3 và list/filter/video 430dp/fontScale 1.0 | **Demo 08/15/16/17** còn thiếu trạng thái Android thật: recovery DATASET_UNKNOWN/command PREPARED/copying/VERIFY_PENDING. Video fixture 2 giây không chứng minh 4K/landscape máy thật/throughput. |

Operator video Drive **837.890.547 byte** có evidence mới tại [worklog preparation](../worklogs/OPERATOR-VIDEO-PREPARATION-20261204.md): chuẩn bị **351.596ms (~5m52s)** gồm COPY 232405ms/HASH 7700ms/SEAL 111094ms; POST dataset **201**, GET dataset readback **200**, UI “Đã gửi dữ liệu”. Throughput quan sát 462KB/s–1,01MB/s là tốc độ được ACK của pipeline, chịu ảnh hưởng mạng/client/server; không phải chỉ tốc độ đường truyền. `f009467` sửa trạng thái xác minh chờ và tiếp tục nộp (FE polling cũ khoảng 20s trong khi BE worker 30s). **PERFORMANCE_FIXED=false**: chưa có benchmark trước/sau cùng điều kiện; lỗi Drive cũ không được phục hồi đầy đủ để quy mọi độ trễ cho một nguyên nhân. Chưa đủ ảnh từng biến thể copy/pending hoặc mọi recovery/cold-start, không mở rộng evidence nhỏ cũ thành tất cả video lớn PASS.

Density 560/fontScale 1.0 đã được khôi phục cuối lượt Operator. Responsive trên **Android 14 emulator** chỉ kiểm bố cục tương đương viewport hẹp, không đổi emulator thành Android 9. **OPPO Android 9 physical và iPhone với Terrain mới: NOT_RUN**. Development linking nhiều NavigationContainers sau density recreation: **NOT_VERIFIED** về root cause; ảnh sạch không chứng minh đã sửa cảnh báo.

## 5. Evidence để truy vết trên GitHub và local

Worklog được link ở trên đã nằm trong Git. Artifact `.cache` dưới đây **chỉ lưu local**, không phải link GitHub và không được commit để chữa link. Khi chia sẻ, kiểm lại không có OTP/password/token/presigned URL/PII. Mỗi evidence cần ghi SHA/tree gồm WIP nếu có, thiết bị/API/ABI, môi trường/actor fixture, lệnh/status/readback, kết quả và giới hạn; ảnh demo không thay runtime.

| Nhóm local | Artifact cần thiết | Nguồn truy vết |
| --- | --- | --- |
| `.cache/login-closeout-20261205/` | Ba TAP + `typecheck-final.log`; `login-final-411.png`, `login-error-411.png`, `login-recovery-411.png`, `login-{360,320}.png`, `login-keyboard-{360,320}.png`; `reporter-before-411.png`, `reporter-{home,inner}-{411,360}.png` | Login `930097f`, test/hygiene `552bb9c`, Reporter logo `e211b9b`; các lệnh và giới hạn ở mục 2/4. Chỉ giữ local, không stage ảnh/log hay thông tin đăng nhập. |
| `.cache/reporter-otp-contract-sync-20261202/` | `http-results.json`; `01-countdown.png`, `02-after-resend.png`, `03-expired.png`, `04-recovery.png`, `05-reporter-home.png` | [OTP worklog](../worklogs/REPORTER-OTP-CONTRACT-SYNC-20261202.md), không lộ OTP/password/token trong năm ảnh đã soát. |
| `.cache/team-qa-bugfix-20261202/` | `crew-01-before-measurements.png`, `crew-02-depth-only.png`, `crew-03-measurement-editor.png`, `crew-04-both-measurements.png`, `crew-05-restored-draft.png` | Evidence BUG-01 hồ sơ thiếu/đủ số đo và lưu lại; xem [unit fix ff7458f](https://github.com/tungnvse182691/FE_Drone_Mobile/commit/ff7458f1fd5e455372b68869786e12abde22bbbc) để phân biệt source sau yêu cầu đơn vị mới. Không gán ảnh cũ thành acceptance cho mọi unit. |
| `.cache/crew-terrain-implementation-20261203/` | `offline-runtime-readback.json`, `offline-submission-readback.json`; ảnh trước/sau/responsive ghi theo checkpoint | [Crew worklog](../worklogs/CREW-TERRAIN-UI-20261203.md), gồm durable ACK và readiness thiếu vị trí. |
| `.cache/reporter-terrain-concepts-20261203/` | `after-home.png`, `after-report.png`, `after-track.png`, `after-detail.png`, `after-supplement.png`, `after-account.png`, `after-profile.png`; `responsive-*.png` theo worklog | [Reporter worklog](../worklogs/REPORTER-TERRAIN-UI-20261203.md). Giữ phân biệt demo, ảnh owner và ảnh runtime. |
| `.cache/operator-terrain-implementation-20261204/` | Các cặp `ui01-home-{411,360-font115}.png`, requests/detail/work-package/map/upload/sync/profile trong worklog; `ui05-log-keyboard-320-font130.png`, `ui05-profile-info-320-font130.png`; `detail-cta-before-411.png`, `detail-cta-after-411.png`, `detail-cta-after-320-font130.png`; hai TAP mục 2 | [Operator worklog](../worklogs/OPERATOR-TERRAIN-UI-20261204.md). Không nhân bản hoặc xóa baseline/business evidence để giảm dung lượng. |

### Hygiene closeout 05/12

- **KEEP:** toàn bộ test/helper còn coverage/caller, worklog lịch sử, probes/scripts tái sử dụng, source/assets đang import, fixtures, APK rollback, media/Vault/journal/DB và evidence owner. `/.cache/` được thêm vào ignore để tránh stage nhầm, không có nghĩa dữ liệu bị xóa.
- **CONSOLIDATE:** chưa có nhóm trùng hoàn toàn đủ căn cứ hợp nhất; không xóa test chỉ vì failure.
- **DELETE đã xác minh nhưng chưa thực thi:** các export cũ trong `.cache/field-p0-export`, `crew-ui-polish-03-export`, `crew-ui-polish-03-export-final`, `crew-ui-polish-03-fix1-export`, `ios-field-upload-01-export`, `final-fix-android-export`, `final-fix-ios-export`; `dist`; hai crash log `hs_err_pid44272.log`/`hs_err_pid8324.log`; asset trùng không caller `assets/logo.png`. Đã kiểm references/config/dynamic imports/links/ownership và đường dẫn trong workspace. Hai lệnh xóa bị automatic approval review chặn với thông báo “blocked by policy”, không có lý do chi tiết; không đổi công cụ để vượt chặn. **Thực tế xóa 0 file, thu hồi 0B**; các ứng viên khoảng 148MB vẫn còn.
- **UNCERTAIN/ngoài scope:** hai worklog handoff untracked `GROUP1-OFFLINE-HANDOFF-20261125.md` và `OFFLINE-HANDOFF-FULL-20261125.md`, cùng artifacts chưa rõ ownership được giữ nguyên, không stage/xóa.

**Native production vẫn NOT_VERIFIED; NATIVE_ACCEPTANCE_VERIFIED=false.** Host/JVM/.NET interop, Android 9 font/icon và QA signer là các bằng chứng có phạm vi riêng. Backlog/gate còn mở tại [09](09-current-status.md), cơ chế tại [05](05-offline-and-sync.md)/[06](06-security-and-local-storage.md), APK tại [07](07-development-environment.md).

## Cập nhật evidence 14/12/2026

| Hạng mục | Trạng thái tại FE `5c8bcbe` | Giới hạn |
| --- | --- | --- |
| Typecheck | `HOST_TEST_VERIFIED` — PASS tại checkpoint trước khi dừng test | Không chứng minh Android/native |
| Targeted suite | `HOST_TEST_VERIFIED` — 103 passed | Không thay HTTP/Android acceptance |
| Full regression | `NOT_RUN` cho lượt sau thay đổi BottomNav cuối | Không dùng tổng cũ làm PASS cho HEAD mới |
| Crew open-task optimization | `SOURCE_VERIFIED` / `LOGIC_TESTED` | GET count là wrapper/source count, chưa có Samsung HTTP trace |
| Operator multipart | `SOURCE_VERIFIED` / `LOGIC_TESTED` theo source và host evidence | Android mode 2/3, Internet throughput, peak RAM và auto-resume root cause chưa đủ evidence |
| Reporter binary cache | `SOURCE_VERIFIED` | Samsung timing biến thiên, chưa gọi `PERFORMANCE_FIXED` |
| Reporter Camera/Photo Viewer | `SOURCE_VERIFIED` | Pinch gesture trên Samsung chưa có lượt acceptance ghi nhận |
| Reporter BottomNav | `SOURCE_VERIFIED` | Android regression riêng `NOT_RUN` |
| HTTP/BE runtime | `NOT_VERIFIED` trong lượt docs | Không restart service hoặc chạy mutation |
| Native production | `NOT_VERIFIED`, `NATIVE_ACCEPTANCE_VERIFIED=false` | Chưa có proof hardware signer/production offline |

Reporter baseline Samsung cho ảnh 6.223.722 byte khoảng `3,60–4,16 s`, có outlier `20,83 s`; Base64 khoảng `0,714–0,747 s`, cache write khoảng `16–20 ms`. Binary path đã loại bước Base64 → ArrayBuffer. Các lượt binary ghi nhận `2,785 s`, `18,900 s`, `25,708 s`, vì vậy chưa đủ cơ sở kết luận cải thiện ổn định trên Internet.

Các backlog cần giữ rõ là Android mode 3, RAM peak, release APK acceptance, Oppo Android 9 acceptance, các ca offline còn thiếu, BottomNav regression, pinch gesture acceptance và unknown object id trên Samsung. Unknown object id chưa có root cause xác định, không gán cho Photo Viewer.
