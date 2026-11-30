# Anti retest và Operator UI — 30/11/2026

Mode: IMPLEMENT_AND_SELF_REVIEW, owner task `ROADGUARD-ANTI-RETEST-AND-OPERATOR-UI-POLISH`.

## Baseline

- FE `main`: `b1ab6964bf10bc15c287e1c7824f99dba9ecb2af`; tracked tree sạch trước task. Untracked lịch sử giữ nguyên.
- BE upstream `976c6451364c45a8c8bb48d9b8040c64dab7ba96`, local merge `94f3395791b89550884f9eb296dd8500d15a043a`.
- Docker API `roadguard-crew-sandbox-api:develop-94f3395`, port 18181; Metro 8081; Android emulator-5554, Android 14, Dev Client hiện có.
- Evidence ngoài Git: `C:/Users/ACER/AppData/Local/Temp/roadguard-retest-20261130`.
- Không merge/build/migration lại; không xóa dữ liệu; native acceptance vẫn false.

## Checkpoint 1 — Reporter logout

Root cause: account render nhánh guest ngay sau synchronous `logout()`, trước khi navigation hoàn tất. Profile cũng có cửa sổ hiển thị nội dung chuyển phiên.

Fix: transient Zustand state riêng cho chuyển màn, bật trước `logout()`. Account/profile không render nội dung trong lúc rời phiên; layout vẫn mount Stack, che bằng nền đục + spinner “Đang đăng xuất…”, ẩn dock. Unmount reset duy nhất trạng thái UI. Auth vẫn bị xóa ngay; không chạm durable draft/media/journal. Guest thật giữ login/register.

Source: `app/(reporter)/{_layout,account,profile}.tsx`, `src/components/reporter/logoutTransition.ts`. Harness `roadfe-screen.cjs` bổ sung logout thật của harness và native AnimatedPressable boundary; cập nhật assertions account theo component hiện hành.

Verification:

- RED trước fix; GREEN `node --test tests/reporter-logout-transition.test.cjs tests/reporter-ui06.test.cjs tests/reporter-nav01.test.cjs tests/reporter-home-recovery.test.cjs`: 35/35 PASS, exit 0.
- `npm.cmd run typecheck`: PASS, exit 0.
- `git diff --check`: PASS; CRLF advisory không phải lỗi whitespace.
- Đọc diff/caller, không thêm API, quyền, token, mật khẩu hoặc signed URL. Email trong test profile là dữ liệu giả `private@example.test`.
- Android profile: xác nhận logout → `reporter-profile-logout-frame-1.png` có overlay đục, không profile/dock → frame-2 login rỗng. Re-login thành công; state chuyển màn đã reset.
- Immediate account screenshots cũ chỉ bắt được frame trước logout, không dùng chúng để khẳng định không có flash.
- Full regression được dồn một lần ở checkpoint cuối theo owner; chưa chạy tại checkpoint này.

## Reporter recovery — Android A/B/C/D

- Nháp QA riêng `1c90a690-4cbe-4160-a87a-14357cdf77ba`, marker `QA-ANTI-RETEST-20261130-A durable draft before send`.
- A: force-stop sau mô tả + hai ảnh camera, mở lại đúng “Tiếp tục bản nháp”; mô tả/2 ảnh/role/GPS còn nguyên. Evidence `reporter-recovery-a-{choice,restored,primary-info,secondary-info}.png`.
- Ảnh chính: GPS thiết bị lúc chụp; ảnh phụ: thời gian chụp + “GPS chỉ được ghi nhận ở ảnh chính.” Không gán GPS chéo.
- Nháp owner `c2c165f9-18f0-47f6-bb3c-fc30208a044e` giữ nguyên, không mở/replay.
- Relay fault injection tái dùng `android-loss-20261129-relay.py`, bản điều chỉnh nằm ngoài Git trong evidence folder. Chỉ POST report có marker QA mới được fault; upload-init được chặn trong cửa sổ thao tác QA có kiểm soát. Không ghi header auth, mật khẩu hoặc signed URL.
- B PASS: chặn upload-init trước forwarding, force-stop rồi mở lại; mô tả/ảnh/GPS và liên kết nháp còn nguyên. Một số socket pooled tồn tại qua ADB reverse nên không tuyên bố mọi init attempt đều bị chặn. Evidence reporter-recovery-b-init-blocked.png, reporter-recovery-b-restored.png.
- C PASS: hai file VERIFIED, relay chặn ba POST report trước forwarding với cùng body/key; restart mở đúng bản đang gửi. Evidence reporter-recovery-c-verified-before-post.png và reporter-recovery-c-restored.png.
- D PASS: relay forward POST, BE trả 201 nhưng relay drop response; force-stop trước retry, mở lại và chủ động tiếp tục đúng QA command. Exact replay 201 cùng report ID 2e19570c-8a90-44e1-ad27-fb44aa1094e5; GET danh sách chỉ một report mang marker QA. Body SHA256 fa5e4fa7a62f586b430c238f4e8f28e711e9b734fa0b3ed483ff9dc2f87ce17e; key SHA256 e7089788fbce49dddde070dab229c97052208f61e614ed21c731b5bc2720ada2. Evidence reporter-recovery-d-{restored,replay-result}.png; relay JSONL ngoài Git, relay đã dừng.
- GPS mapping PASS: BE trả evidence đảo thứ tự request nhưng UI vẫn đúng file identity: primary c4000f65-b4ed-4fc4-b0b4-0ae0aef478d6 có CAPTURE GPS 10.7626217/106.6601717, accuracy 5; secondary 02b3b6e6-935d-4806-adcf-b23e700a7eb9 UNKNOWN/null. Hai ảnh camera emulator đen nên không dùng nội dung ảnh để khẳng định khác nhau. Evidence reporter-submitted-{primary,secondary}-info.png.
- Isolation Android khác account chưa chạy gửi riêng; targeted session/isolation tests đã có. Không mở hoặc tiêu thụ draft owner.

### Checkpoint Operator Home/list

- Android mở Home, Requests, bộ lọc và danh sách Đang thực hiện. Nhiều task ACCEPTED cùng bị gắn “NHIỆM VỤ HIỆN TẠI” dù DTO không cấp khái niệm này; trái DESIGN OP-UI-06.
- Bỏ nhãn suy diễn tại Home-only row và shared OperatorTaskRow; giữ status badge, KPI, ordering, filter, callback/identity/deadline.
- RED 2 assertion trước sửa; GREEN `node --test tests/operator-ui-integration.test.cjs tests/operator-home-premium.test.cjs`: 16/16. `npm.cmd run typecheck` exit 0, `git diff --check` exit 0. Full regression cuối task.
- Evidence trước/sau: `operator-home-before.png` / `operator-home-after.png`; `operator-ongoing-before.png` / `operator-requests-after.png`. Android Dev Client nhận Fast Refresh, đã xem ảnh sau sửa.
- Không đổi quyền, API, offline hoặc tokens. Self-review diff chỉ bỏ nhãn/styles thừa và đồng bộ assertions; không secrets.

## Signed Offline REPAIR NORMAL — Android + Docker

- Task riêng 38547d1f-178d-488f-b475-aea80cd24365, Crew A, project 72f84201-c001-4000-8000-000000000001; assignment e25fbd97-6f84-4559-a803-b3efed5341c3; package 6405eea9-da5b-42ec-b041-94fc71c48e70, item 1043ee12-a4d6-4138-a6db-47bf8c63c28b, binding d7aa3c9d-d0f8-4981-8165-71bb06d985f0.
- Mỗi bước tải snapshot mới trên chính thiết bị ký, chặn kết nối bằng ADB reverse tới port đóng 18184, ký bằng QA software provider rồi reconnect 18181. Không thay native gate.
- REPAIR_ASSESSMENT: camera BEFORE + depth 5 cm + QA-ruler/QA-depth-measurement; origin 9bacbc59-fecf-4200-91e3-930ef775a7f9, snapshot 4f7a6c78-843b-4c1a-98ec-3213c6a9f062, batch e90b3ab9-a194-4309-abce-c88fa3539290.
- REPAIR_EXECUTION_START: origin 752fba28-9d7a-4566-8c07-df4c97f5270c, snapshot 38c4e245-82bd-4419-9ff7-b598b9c126ca, batch daafffdb-ce5d-451a-bb39-7b2c9354f69a. PM readback item InProgress.
- REPAIR_EXECUTION_FINISH: origin d491eb9a-c84b-4d2d-8f04-3f02bb89361a, snapshot 98b3c029-8efc-4e3e-adbe-2d9297e40e7c, batch 11096010-1a12-4d1f-aa9b-19538e435fbd.
- Cả ba GET origin 200 COMMITTED + durableAcknowledgment=true đúng actor/task/item. Evidence crew-normal-durable-receipts.json ngoài Git và crew-normal-*.png. Không lấy batch HTTP 200 làm chứng minh duy nhất.
- BEFORE file 17924afa-5031-4ce7-9505-cda4d3d508f3, upload 8b859670-3622-4cdf-b8f5-8e190f77b465 VERIFIED. Approved plan hash khớp proposal hash 1bce9ba35ab931c243df340a96b0902578db5f75ac9b9c072ff36e7928be5875.
- Giới hạn trình tự: contract FINISH không chứa AFTER; UI yêu cầu repairClaim trước chụp AFTER. Đã ký FINISH và lấy durable receipt trước, sau đó offline chụp AFTER, restart xác nhận draft/ảnh/GPS 10.762622/106.660172 accuracy 5 còn nguyên; AFTER vẫn chờ tải. Không POST hoàn tất/PM closeout. Không tuyên bố AFTER đã gửi. Snapshot sau FINISH 4c1d3cbb-a3a2-4948-afd2-bbe7c556e626.
- Time provenance UNCERTAIN/UNKNOWN, verifiedOriginalAt=null. Signer SOFTWARE, NATIVE_ACCEPTANCE_VERIFIED=false; không chứng minh TEE/StrongBox/thời gian tin cậy. Fixture snapshot scope 140–142 m và QA simulated chainage 90 m không chứng minh địa lý thực địa.

## Operator walkthrough bổ sung

- Đã mở Home, Requests (filter 7 lựa chọn/search đúng task), detail 7792 accepted, work-package, survey-map cả hai phân đoạn, upload, sync, log, profile, thông tin cá nhân, change-password. Keyboard search/log ẩn dock và khôi phục sau Back.
- Upload task 7792f472-be14-44ab-8613-069b47bbe069: chọn drone RG-DRONE-0001, MP4 28.9 MB, native picker mở/cancel giữ file; date 30/11/2026 và time 03:32 mở/cancel giữ giá trị. Lưu nháp rồi force-stop/restart giữ đúng task/video/drone/date/time. Sau đó đã nộp thành công; chi tiết receipt/readback ở checkpoint cuối. Evidence operator-upload-cta-after.png và operator-upload-restart-restored.png.
- Không khôi phục SRT picker: owner decision b2569b2, worklog 2026-11-19-operator-uiux-consistency checkpoint 11 đã yêu cầu bỏ picker tùy chọn; giữ wire/legacy telemetry recovery.
- Submitted detail 4714ad72-0a5b-4d94-abc8-d0a455fbe2a8: đọc lần nộp 1 và video 5.8 MB, phát video thật, mở immersive và quay lại. Lần đầu dùng sai query id thay taskId chỉ là test navigation sai, không phải lỗi FE.
- Đã thấy system status icons trắng trên nền viewer sáng; modal thiếu StatusBar riêng. Thêm expo-status-bar riêng theo light/dark viewer, Android xác nhận icon tối trên nền sáng và icon sáng trên immersive đen; Back về detail. Evidence operator-submitted-video-viewer.png / operator-video-statusbar-after.png. Không thay shared provider/native config.
- CTA detail/upload đổi chữ neutral trên gold theo DESIGN; optional Button.textStyle không đổi default role khác, disabled style vẫn ưu tiên. Press feedback opacity 0.85 trên gold giữ tương phản.
- Targeted CTA + viewer/playback/draft: 76/76 PASS; viewer thêm assertion RED trước fix. TypeScript exit 0. Full regression cuối task.
- Password screenshot cũ là Google autofill dialog, không phải proof keyboard; chưa dùng kết luận PASS. Screenshot restart đã ổn định không thay proof lần render đầu.

## Signed authority revocation — preflight PASS, server transport NOT_RUN

- Tạo task riêng fd5c475d-1042-4bd9-83dc-3f8dc2741022 qua POST field-inspection-tasks 201, MEASURE_ONLY/NewAssigned, Crew A, assignment cc876f3f-7262-43bd-b7ee-f80da5df565f, version AAAAAAAIJBA=.
- Defect QA OPEN d74d3a7d-9b1a-48eb-a67f-5dc98bfcffdb, route 80ac4ed4-416b-4560-864d-8ebb61fbbb0f. Không sửa defect cũ. Attempt nguồn VERIFIED trước đó trả 409 source_not_ready, không bypass guard.
- Task fd5 không dùng tiếp vì snapshot 409 offline_location_source_unavailable; không bypass và giữ dữ liệu.
- Fixture riêng thay thế 8bd6345b-dbec-4ce9-a1ca-ded35078da0e: MEASURE_ONLY/NewAssigned của Crew A. Tải snapshot, offline lưu signed FIELD; PM reassign qua API chính thức 201 sang Crew B 72f84201-a001-4000-8000-000000000009.
- Reconnect và chủ động gửi đúng command QA: Mobile báo đã luân chuyển, giữ nháp. GET readback vẫn Crew B/NewAssigned, chưa firstStart/latestSubmission. Evidence signed-revoke-prepared-offline.png, signed-revocation-reassignment.json, signed-revoke-replay-denied.png, signed-revoke-after-replay-readback.json.
- ANDROID_E2E_VERIFIED cho chặn sau ký trước transport. Source src/offline/crewSignedSync.ts assertSignedAssignments chặn bằng authorized task read 403; Metro không có POST /offline/sync của ca này. Phản hồi từ chối trên server transport signed sync NOT_RUN; không bỏ preflight để ép request đi qua.

## Operator decline keyboard — source fix

- Android tái hiện: focus lý do ở cuối màn nhưng keyboard che toàn bộ input/CTA. ScrollView có keyboardDismissMode on-drag nên phải kéo tay và đóng keyboard mới tiếp tục được. Source màn không có KeyboardAvoidingView hoặc phối hợp focus/resize.
- Thêm KeyboardAvoidingView đúng màn, scrollRef + listener keyboardDidShow/onScrollLayout chỉ cuộn khi input lý do đang focus. Panel cung cấp callback focus/blur, không thay prepare/dispatch, payload, journal, authority hoặc hai bước xác nhận.
- RED test thiếu callback trước fix; GREEN targeted decline/UI02A/UI03/UI06 88/88, exit 0. Evidence operator-decline-keyboard.png trước, operator-decline-keyboard-final.png sau: đã nhập lý do, input/CTA trên keyboard, chưa lưu/gửi từ chối.
- Google Maps: nút detail task 2b0dc125 mở Maps đúng điểm tiếp cận 11.146111/106.459444; không bắt đầu navigation. Evidence operator-google-maps-external.png.
- Đổi mật khẩu: đã focus input với keyboard thật, cuộn tới xác nhận/CTA và Back; không nhập/đổi mật khẩu. operator-password-keyboard-new.png / operator-password-keyboard-scroll.png. Dialog autofill cũ không dùng thay bằng chứng keyboard.

## Safe Area — lần render đầu và bàn phím

- Reporter: reporter-login-frame-1.png là Home loading đầu sau login; reporter-cold-long-07.png là Home loading đầu sau cold restart, trước đó frame 06 vẫn AppFontGate. Header/dock nằm trong insets. Các frame trắng cũ không dùng làm bằng chứng PASS.
- Reporter report form: focus mô tả, input tự cuộn trên bàn phím, dock ẩn; Back đóng bàn phím, Back tiếp về Home. reporter-keyboard-safearea.png đã xem trực tiếp. Không tạo thêm report hoặc mở nháp owner cho ca này.
- Operator: operator-cold-frame-10.png là Home đầu sau cold restart, header/dock đúng inset; Requests/search, Log, decline, password đã kiểm keyboard/scroll/Back. Không cần sửa thêm ProviderInsetScreens hoặc layout Crew.

## Operator — coverage route thực

Tất cả 10 route màn hình dưới đây đã trực tiếp mở; _layout.tsx được kiểm qua navigation/dock/session. Không có route chi tiết drone, thông báo hoặc start task riêng trong cây Operator hiện tại.

| Route trong app/(drone) | Android đã kiểm | Evidence chính |
| --- | --- | --- |
| home.tsx | loading đầu, dữ liệu, card, navigation, press | operator-home-before.png / operator-home-after.png; operator-cold-frame-10.png |
| requests.tsx | 7 filter, search task, keyboard, scroll, Back | operator-filter-options.png; operator-search-keyboard.png; operator-requests-after.png |
| request-detail.tsx | accepted/submitted, nhận QA task, pending/replay, Maps | operator-detail-before.png / operator-detail-after.png; operator-accept-replay-result.png |
| request-decline.tsx | nhập lý do, keyboard, scroll, Back; không gửi từ chối | operator-decline-keyboard.png / operator-decline-keyboard-final.png |
| work-package.tsx | mở đúng task, đọc phạm vi và Back | operator-map-before.png và walkthrough hierarchy của task 7792 |
| survey-map.tsx | cả hai phân đoạn, Maps, Back | operator-map-segment1.png; operator-google-maps-external.png |
| upload.tsx | chọn drone, picker cancel, date/time, lưu/restart, gửi và readback | operator-upload-cta-after.png; operator-upload-restart-restored.png; operator-upload-current.png |
| sync.tsx | empty/refresh, pending command, restart, receipted history | operator-sync-read-only.png; operator-sync-pending-command.png; operator-sync-receipted-history.png |
| log.tsx | empty, advanced GET theo task, keyboard/Back | operator-log-readback.png; operator-log-keyboard.png |
| profile.tsx | thông tin cá nhân, mở đổi mật khẩu, logout/relogin | operator-profile-info.png; operator-password-keyboard-scroll.png; operator-logout-transition.png |

- Auth dùng chung: mở change-password, keyboard/scroll/Back, không đổi mật khẩu. Video đã gửi task 4714: mở file thật, playback/immersive/Back; operator-submitted-video-viewer.png / operator-video-statusbar-after.png.
- _layout không phải màn độc lập. Không tạo route mới. Walkthrough không đồng nghĩa mọi error/state nghiệp vụ đã PASS; chưa dispatch từ chối, chưa đổi mật khẩu, không thử AI inference. Motion hiện có được giữ, không thêm thư viện/animation. Reduce Motion chưa kiểm riêng bằng Android system setting; không tuyên bố gate này PASS.

## Operator — phục hồi command UNKNOWN sau restart

- PM tạo hai task QA riêng qua POST survey-tasks 201: 8661f849-1f6d-4298-9c10-0567d1e93f87 và cec3eb71-f337-48aa-912d-ff314a247783. Dùng project/scope có thật, BASELINE, manual access point, hạn +24h; không sửa BE hoặc owner task.
- Task 8661 nhận thành công nhưng reverse tới port đóng không ngắt socket pooled. File operator-accept-offline-unknown.png không chứng minh UNKNOWN; GET operator-accept-before-replay.json là ACCEPTED. Không tính là ca offline PASS.
- Task cec3: relay tái dùng được scope đúng POST /survey-tasks/cec3eb71-f337-48aa-912d-ff314a247783/accept. Force-stop để đóng socket cũ; relay chặn trước forwarding. Android hiển thị “Cần kiểm tra kết quả”, Sync có một command chưa rõ kết quả; GET task NEW_ASSIGNED.
- Force-stop/restart: command còn trong Sync; mở đúng detail, xác nhận gửi lại. Relay PASS ghi POST 200, GET ACCEPTED. Body SHA256 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a; key SHA256 bb7a469b68d671b349f49a0f1615e66927212c954a56588657b8ebe851d4e276 không đổi.
- Evidence operator-accept-confirmation-unknown.png, operator-unknown-restored-after-restart.png, operator-accept-replay-result.png, operator-unknown-before-replay.json, operator-unknown-after-replay.json, operator-fault-attempts.jsonl. Đây là blocked-before-forward/recovery, không phải mất response sau BE commit; ca Reporter D ở trên mới chứng minh lost response.
- Relay đã dừng; ADB reverse 18181→18181 và 8081→8081 được phục hồi.

## Operator — nháp 7792 đã nộp và readback

- Android bấm nộp đúng nháp task 7792; hierarchy thực có “Đang gửi khảo sát”, “Đang tải video…”, progress 0% và “Dừng tải lên”. Bộ ảnh operator-upload-progress-00…11.png bắt trước click, không dùng để chứng minh progress. Không lặp upload chỉ để lấy lại ảnh.
- Android kết thúc “Đã gửi dữ liệu”; bấm “Đọc lại kết quả nộp” thành công. Screenshot operator-upload-current.png đã xem trực tiếp.
- HTTP GET /survey-tasks/7792f472-be14-44ab-8613-069b47bbe069 200 SUBMITTED.
- GET /datasets/0198405d-f3dd-4e44-9bca-14568fd810d5 200: task/actor/device/scope đúng, integrityStatus PASSED, telemetryStatus MISSING (video-only hợp lệ), recordedAt 2026-11-29T20:32:00Z tương ứng 30/11 03:32 +07:00.
- File bd1882dd-22c3-4fe5-9a12-d2ecf1207182, 30,294,542 bytes, video/mp4, SHA256 87beacff5cd598ae1828ed05b09b55d24fca1d40683f4e81971f2b8c671deb7c. GET coverage 200: position/quality/overall UNKNOWN, method coverage-not-evaluated.v1. Nộp/integrity PASS không phải coverage PASS hoặc AI inference PASS.
- Evidence operator-upload-task-final-readback.json và operator-upload-dataset-final-readback.json ngoài Git. Script GET cũ giữ closure token hết hạn nên trả 401; direct GET dùng phiên QA mới đã xác nhận /me 200 trả 200. Đây không phải lỗi app.

## Gate cuối, Git và giới hạn

| Ca | Kết quả và phạm vi |
| --- | --- |
| REPORTER-01 A/B/C/D | PASS Android recovery, đúng draft/media/GPS/command; D không tạo report trùng |
| Reporter logout/GPS | PASS chuyển màn logout và metadata theo file; không áp chính sách Crew |
| Safe Area Reporter/Operator | PASS các thời điểm render/keyboard/tab/Back đã nêu; không suy rộng mọi thiết bị |
| Offline NORMAL REPAIR | PASS ba signed origin COMMITTED; AFTER/final closeout chưa nghiệm thu |
| Signed authority revoked | PASS client preflight; server transport NOT_RUN |
| Operator recovery 7792 | PASS nháp/restart/video submit/readback; coverage UNKNOWN |
| Operator command UNKNOWN | PASS blocked-before-forward, restart và exact replay |

- Mode tự triển khai/tự review, không gán là independent review. Skills Product Design/Expo và local UI được áp dụng theo phạm vi task; giữ palette/font/tokens, không redesign.
- Commits source: 9a87961 (Reporter logout); 7bf18f0 (Operator Home/list); 2248646 (CTA contrast/video StatusBar/decline keyboard). Các nhóm chỉ retest không tạo source commit rỗng.
- Full lần đầu: 2532 ca, 2506 PASS/26 FAIL do harness/expectation cũ. Sửa 11 file test: stub StatusBar/Platform/logout hook, AnimatedPressable, bottom inset Android 27 chỉ một lần, upload identity không map bằng URI, autosave cùng draft qua unmount, explicit new form giữ draft cũ. Không bỏ guard hoặc sửa production để làm test xanh.
- Targeted `node --test` cho 11 test files: 212/212 PASS; reporter-modern-ux sau assertion inset 27: 17/17 PASS. Logs targeted-harness-recheck.log và full-regression recheck ngoài Git.
- `npm.cmd run typecheck`: exit 0. `git diff --check`: exit 0.
- Full cuối: `node --test --test-concurrency=4 tests/*.test.cjs` → 2532/2532 PASS, fail 0, skip 0, exit 0, 212822.8044 ms. Evidence final-full-regression-recheck.log. Không chạy lại full sau cập nhật Markdown.
- Privacy/icon/UD-06 review không phát hiện vi phạm trong thay đổi. Diff cuối chỉ tests/docs; không credentials/token/OTP/signed URL. Không build APK/Docker/dependency, không đổi native gate.
- Dung lượng cuối: C 8.55 GiB, D 3.71 GiB. Untracked lịch sử giữ nguyên; không stage .cache, logs, native output hoặc mydatabase.db. Working tree tracked sẽ sạch sau commit test/docs; không push.
- Gate còn thiếu: signed server transport revocation NOT_RUN vì client preflight chặn; Reporter cross-account Android recovery chưa chạy riêng (logic isolation có tests); AFTER QA Crew còn pending, chưa final closeout/PM acceptance; hardware signer/TEE/StrongBox NOT_RUN, NATIVE_ACCEPTANCE_VERIFIED=false. Không báo FULL UI PASS hoặc native acceptance PASS.

## ROADGUARD-CLOSE-REMAINING-ACCEPTANCE — Operator Reduce Motion

- Baseline FE `c6184c6`, BE `94f3395`, Docker `develop-94f3395` healthy. Android 14 `emulator-5554`, Dev Client hiện có qua Metro 8081 và API 18181. Evidence ngoài Git `C:/Users/ACER/AppData/Local/Temp/roadguard-close-20261130`.
- `ANDROID_E2E_VERIFIED` cho thao tác được thử. Đặt `window_animation_scale`, `transition_animation_scale` và `animator_duration_scale` về `0`, mở lại Dev Client. Home → danh sách, mở bộ lọc, mở thẻ nhiệm vụ đã nộp `25324063` và Back về Home vẫn hoạt động. Ảnh `motion-off-home.png`, `motion-off-requests.png`, `motion-off-back.png` (bộ lọc mở), `motion-off-detail-confirmed.png`, `motion-off-home-return.png`. Ảnh tĩnh xác nhận trạng thái và điều hướng, không đo tốc độ animation từng frame.
- Khôi phục và đọc lại ba giá trị gốc theo thứ tự `1.0`, `1.0`, `null` (khóa chưa đặt). Evidence `motion-original.json`, `motion-restored.json`. Không thấy lỗi ở các thao tác đã thử, không sửa source. Dataset cũ, coverage, AI và native gate giữ nguyên.

## ROADGUARD-CLOSE-REMAINING-ACCEPTANCE — Crew NORMAL AFTER

- `BLOCKED` tại phục hồi nháp AFTER qua lần đăng nhập mới. Android mở đúng hồ sơ `38547d1f-178d-488f-b475-aea80cd24365` bằng Crew A. UI hiện “Có nháp từ lần đăng nhập trước”, báo giữ ảnh/số đo/lệnh cũ trên máy và chỉ cho tạo nháp trống. Evidence `crew-task-online.png`, `crew-prior-session-options.png`. Không bấm tạo nháp trống hoặc chụp lại để thay ảnh gốc.
- HTTP ngày 30/11/2026 qua Docker sandbox BE `94f3395`: Crew `GET /api/v1/projects/{projectId}/field-inspection-tasks/{taskId}` 200 `InProgress`, `repairContext.mode=NORMAL`, chưa có `attempt` hay `finalDecision`. PM `GET /api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}` 200 `InProgress`. Evidence `crew-item-readback.jsonl`. Ba signed origin COMMITTED dùng evidence checkpoint trước, không thực hiện lại.
- `src/api/crewFieldDraft.ts:252` chỉ phục hồi/đối soát phiên cũ khi nháp có command; dòng 289–299 từ chối khôi phục nháp khác `scope` rồi chỉ hỗ trợ tạo nháp trống. `prepareFieldRepairClaim` dòng 471–483 cũng không nhận lại ảnh hoặc số đo khác phiên. `app/(crew)/field-review.tsx:496–506,736–742` chỉ mở các lựa chọn tương ứng. Blocker là luồng phục hồi nháp trên Mobile sau đăng nhập lại, trước bước upload; chưa có lỗi HTTP upload từ ca này.
- `NOT_RUN`: upload ảnh AFTER gốc/VERIFIED, nộp hồ sơ và readback GPS/số đo, PM review, Supervisor final confirmation, Android đọc nghiệm thu. BE `RepairExecutionController.cs:41` hỗ trợ review và `RepairPackagesController.cs:52` hỗ trợ final confirmation; `RepairWorkflowRepository.Producing.cs:46–55` yêu cầu item Reviewed cùng current attempt/intake và PM ACCEPT hợp lệ. Chưa đủ điều kiện gọi các mutation này. Bước còn thiếu để tiếp tục cùng ảnh là phục hồi có xác thực đúng actor/environment/assignment từ phiên cũ theo cơ chế hợp lệ.

## ROADGUARD-CLOSE-REMAINING-ACCEPTANCE — Reporter cách ly theo tài khoản

- `ANDROID_E2E_VERIFIED` cho A → B → A qua UI được hỗ trợ. Reporter A tạo nháp QA mới `QA-REPORTER-ISOLATION-20261130 draft only`, nhập mô tả và chụp hai ảnh. Giữ nháp ở trạng thái Chờ tải trước khi đăng xuất. Evidence `reporter-a-before-switch.png`.
- Reporter B là tài khoản seed có sẵn, login API sandbox thành công, `GET /api/v1/me` 200 role `REPORTER`; đăng nhập riêng trên Android. Home không có lối phục hồi của A, form mới có 0/2 ảnh, mô tả rỗng, không lấy GPS/ảnh/lệnh của A để gửi. Evidence `reporter-b-home.png`, `reporter-b-blank-form.png` và `reporter-b-account.png` ngoài Git. Ca này kiểm bằng UI với nháp chưa gửi, không thực hiện cross-account POST hoặc replay lệnh cũ. Source `src/store/reporterRecovery.ts:23–69` lọc owner/environment và kiểm phiên trước khi mở lại.
- Quay về Reporter A, vào Nội dung đã lưu và chọn “Tiếp tục bản nháp” của ca QA mới. Mô tả, hai ảnh, thời điểm chụp và GPS chính khoảng 5 m còn nguyên; ảnh phụ chỉ có thời điểm và thông báo chính sách GPS. Evidence `reporter-a-recovery-list.png`, `reporter-a-restored.png`, `reporter-a-restored-primary.png`, `reporter-a-restored-secondary.png`. Thumbnail camera của emulator màu đen, ảnh chỉ chứng minh hai mục và metadata còn trên form. Nháp owner và lệnh cũ không mở, không phát sinh phản ánh mới.
- Đối chiếu policy gửi mới `app/(reporter)/report.tsx:196–204` và bổ sung `app/(reporter)/report-supplement.tsx:192–200`: chỉ `PRIMARY` gọi GPS, `SECONDARY` lưu `photoLocation=null`, `locationSource=UNKNOWN`. Bổ sung chỉ đọc source trong lượt này. Nhãn tiến trình camera dùng chung “Đang lấy GPS và chuẩn bị ảnh…” cũng xuất hiện khi chụp ảnh phụ; metadata và điều kiện gọi GPS vẫn đúng. Ghi nhận copy UI, chưa sửa source.
- Ba checkpoint lượt này chỉ thêm evidence. `git diff --check` PASS; không chạy suite hoặc build. ADB reverse 8081/18181 giữ nguyên, Dev Client để ở nháp QA Reporter A. `NATIVE_ACCEPTANCE_VERIFIED=false`.

## CREW-PRIOR-SESSION-DRAFT-RECOVERY-FIX — 30/11/2026

- Baseline Mobile `59ff24e` trên `main`. Crew recovery `e2952b8`, Reporter camera copy `553bf4b`. Android dùng Dev Client hiện có trên `emulator-5554`, Metro 8081 và Docker API `develop-94f3395` qua 18181. `NATIVE_ACCEPTANCE_VERIFIED=false`.
- `ANDROID_E2E_VERIFIED` cho recovery của Crew A. Sau khi đăng nhập lại, mở đúng task NORMAL `38547d1f-178d-488f-b475-aea80cd24365`, chọn **Tiếp tục nháp đã lưu**. Ảnh AFTER gốc, GPS lúc chụp (độ chính xác 5 m), số đo 5 cm và lý trình 90 m xuất hiện lại. Đã gửi hồ sơ đo kiểm sau sửa rồi gửi hồ sơ hoàn tất. Android hiển thị **Đã gửi hồ sơ**, chờ quản lý đánh giá. Evidence `crew-prior-session-verified-option.png`, `crew-after-restored.png`, `crew-after-restored-gps.png`, `crew-repair-attempt-submitted.png`. Giữ nguyên ba signed origin đã `COMMITTED`.
- Docker HTTP GET 200 cho task, submission, file và task evidence. Submission `805e2812-73c2-483d-9d44-39287264f8c7` liên kết attempt `605d48c7-fc4d-40f7-b524-88c25e07077c`. File AFTER `ce466557-398d-4080-94e0-6a693306add3` `VERIFIED`, 27.482 byte, SHA-256 `970a58eee3a68aa9280bdc513d5845f9129dfb2467e4fa22f94d56288b91e796`. Checksum, GPS và số đo khớp readback. Task và item ở `Submitted`. Readiness là `INCOMPLETE`, lý do `AFTER_ATTEMPT_BINDING_UNAVAILABLE`. Evidence `crew-normal-before-review.jsonl` và `crew-normal-after-review.jsonl`.
- PM gọi một lần `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts/reviews` với `ACCEPT`, đúng submission và item ETag hiện hành. Kết quả `409 repair_review_source_insufficient`, correlation ID `fe7323e7-604b-4b75-af33-bba6a10b0d2a`. GET sau đó xác nhận item còn `Submitted`, cùng attempt và ETag. Evidence `crew-normal-pm-review.jsonl`.
- `BE_CONTRACT_GAP` cho phần duyệt ca signed NORMAL này. GET origin `d491eb9a-c84b-4d2d-8f04-3f02bb89361a` trả 200, `COMMITTED`, `durableAcknowledgment=true`, `timeProvenance=UNCERTAIN` (`crew-normal-finish-receipt-current.jsonl`). Ở BE `94f3395`, `RepairWorkflowRepository.Offline.cs:211–215` tạo offline execution với thời điểm gốc chưa xác minh. `RepairWorkflowRepository.Producing.cs:140–145` yêu cầu FINISH có thời điểm gốc đã xác minh và loại `Uncertain`. `OfflineWorkflowRepository.Transfer.cs:512–528` chỉ cho `/offline/starts/reconcile` xử lý batch một `FIELD_START`. Chưa tìm thấy operation công khai để xác minh lại thời điểm của signed `REPAIR_EXECUTION_FINISH` đã `COMMITTED` trên fixture này. Cần BE có luồng xác minh provenance của FINISH gốc để tiếp tục PM ACCEPT trên cùng hồ sơ. Supervisor final confirmation và Android đọc lại kết quả nghiệm thu `NOT_RUN` vì chưa đạt trạng thái `Reviewed`.
- Kiểm chứng source lượt này gồm targeted Crew 196/196, Reporter 39/39, TypeScript và `git diff --check` đều exit 0. Ca chặn Crew khác, môi trường khác, assignment bị thu hồi hoặc thay mới, signed reservation, upload/hủy chưa rõ kết quả và đổi phiên giữa chừng được kiểm bằng targeted tests. Nhãn camera Reporter đã chỉnh ở cả gửi mới và bổ sung. Android cho hai nhãn mới `NOT_RUN`. Không chạy full regression hoặc rebuild. Evidence QA lưu ngoài Git tại `C:/Users/ACER/AppData/Local/Temp/roadguard-close-20261130`.
