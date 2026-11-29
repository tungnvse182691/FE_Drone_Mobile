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

## Reporter recovery đang kiểm

- Nháp QA riêng `1c90a690-4cbe-4160-a87a-14357cdf77ba`, marker `QA-ANTI-RETEST-20261130-A durable draft before send`.
- A: force-stop sau mô tả + hai ảnh camera, mở lại đúng “Tiếp tục bản nháp”; mô tả/2 ảnh/role/GPS còn nguyên. Evidence `reporter-recovery-a-{choice,restored,primary-info,secondary-info}.png`.
- Ảnh chính: GPS thiết bị lúc chụp; ảnh phụ: thời gian chụp + “GPS chỉ được ghi nhận ở ảnh chính.” Không gán GPS chéo.
- Nháp owner `c2c165f9-18f0-47f6-bb3c-fc30208a044e` giữ nguyên, không mở/replay.
- Relay fault injection tái dùng `android-loss-20261129-relay.py`, bản điều chỉnh nằm ngoài Git trong evidence folder. Chỉ POST report có marker QA mới được fault; upload-init được chặn trong cửa sổ thao tác QA có kiểm soát. Không ghi header auth, mật khẩu hoặc signed URL.
- B: đã chặn upload-init trước khi forward tới BE, force-stop. B/C/D và file identity/readback đang tiếp tục; chưa ghi PASS toàn nhóm.

## Các gate còn lại

### Checkpoint Operator Home/list

- Android mở Home, Requests, bộ lọc và danh sách Đang thực hiện. Nhiều task ACCEPTED cùng bị gắn “NHIỆM VỤ HIỆN TẠI” dù DTO không cấp khái niệm này; trái DESIGN OP-UI-06.
- Bỏ nhãn suy diễn tại Home-only row và shared OperatorTaskRow; giữ status badge, KPI, ordering, filter, callback/identity/deadline.
- RED 2 assertion trước sửa; GREEN `node --test tests/operator-ui-integration.test.cjs tests/operator-home-premium.test.cjs`: 16/16. `npm.cmd run typecheck` exit 0, `git diff --check` exit 0. Full regression cuối task.
- Evidence trước/sau: `operator-home-before.png` / `operator-home-after.png`; `operator-ongoing-before.png` / `operator-requests-after.png`. Android Dev Client nhận Fast Refresh, đã xem ảnh sau sửa.
- Không đổi quyền, API, offline hoặc tokens. Self-review diff chỉ bỏ nhãn/styles thừa và đồng bộ assertions; không secrets.

- Recovery B/C/D; GPS mapping sau gửi, isolation.
- Safe Area Reporter/Operator ở các trạng thái owner yêu cầu.
- Signed Offline REPAIR NORMAL và transport thu hồi quyền còn thiếu.
- Full Operator route walkthrough, sửa UI có evidence trước/sau.
- TypeScript/targeted checks theo diff, full regression cuối, Knowledge Space và handoff cuối.

Chưa hoàn tất task. Không dùng checkpoint logout để kết luận Android/native/offline toàn bộ PASS.
