# Warm Minimalism Phase 01 — Auth + Reporter

- Mode: IMPLEMENT_AND_SELF_REVIEW; owner approved Master Spec 02/12/2026 and Phase01 prompt.
- Baseline FE: `331f6f92dfaf7292efa2de415b7ddc1242323583`, main; BE: `3886427274263c0531af23291e01d7154faa08a8`, Docker local 18181. Metro 8081; existing Pixel emulator-5554 / API34 only.
- OPPO is excluded. No APK/native build, dependency, endpoint, API, journal, security or font-loader change. MaterialIcons and native font fixes preserved. NATIVE_ACCEPTANCE_VERIFIED=false.
- Evidence root: `.cache/warm-minimalism-phase01-20261203/` (runtime screenshots, excluded from Git).
- Initial foreign tracked changes were verified as line endings only; Knowledge Space and unrelated untracked handoffs/logs are preserved.
- Initial resources: C 8,067,452,928 bytes free; D 41,065,603,072 bytes free; RAM 512,048 KiB available. No additional emulator or heavy parallel tasks.

## Baseline audit / action preservation matrix

All baseline images below were captured on Pixel before implementation. Master Spec sections 2–4 apply to every route; Auth maps to section 5/MUI-03, Reporter to section 8/MUI-10/11.

| Route | Observed issue / planned presentation change | Actions and authority preserved | Before image |
|---|---|---|---|
| Auth index | Old theme, decorative circles, oversized branding; warm hierarchy and recovery modal | Login, role/Web guards, public portal, registration, employee vs Reporter recovery | before-auth-login.png |
| Auth register | Invalid CTA disabled without field feedback; inline errors + first invalid focus | Pending registration, exact replay, same key/body, account/environment isolation | before-auth-register.png |
| Auth otp-verify | Adjacent recovery CTAs and technical message; spacing, secondary login, disclosure | Server deadline, resend cooldown, intent/generation/idempotency | before-auth-otp.png |
| Auth force-change-password | No per-field feedback, small visibility control; readable form | Forced/voluntary API-004, session guards, logout and navigation | before-auth-password.png |
| Reporter home | Actions compete, gold theme; primary vs secondary hierarchy | Guest/auth state, real recent reports, refresh/recovery/pagination | before-reporter-home.png; before-reporter-home-guest.png |
| Reporter report | Large card radii, processing states need readable hierarchy | Description, capture, GPS, vault, checksum, verified upload, frozen submission | before-reporter-report.png |
| Reporter capture | Small remove target; distinguish photo controls | Capture permission, main/extra photos, source, original metadata | before-reporter-capture.png |
| Reporter uploads | Legacy palette; queue readability | Truthful queued/error/verified state, scoped retry and receipt | before-reporter-uploads.png |
| Reporter track | Legacy cards/status spacing; warm list | Actual status mapping, refresh, pagination, detail navigation | before-reporter-track.png |
| Reporter report-detail | Legacy hierarchy; image/loading and metadata readability | Private image access, existing retry/viewer/supplement permission | before-reporter-report-detail.png |
| Reporter report-supplement | Legacy form; coherent frozen/read-only state | Current version, conflict and immutable submission identity | before-reporter-report-supplement.png |
| Reporter feedback | Existing unavailable message | Preserve BE unavailable state; no fake rating feature | before-reporter-feedback.png |
| Reporter account | Large gold identity panel; compact readable identity/actions | Guest login/register, profile, password and scoped logout | before-reporter-account.png |
| Reporter profile | Legacy identity/menu/stats; consistent text and spacing | Real profile/counts and existing menu actions | before-reporter-profile.png |

## Triển khai / phạm vi bảo toàn

- MUI-03: bốn route Auth và modal khôi phục dùng Warm tokens; đăng ký cho bấm CTA để hiện lỗi từng trường và focus lỗi đầu, không dispatch khi dữ liệu không hợp lệ. Chính sách độ mạnh mật khẩu vẫn do BE quyết định. AuthNotice giữ mã đối soát trong disclosure có thể sao chép.
- OTP: logo 72 → 88dp (+22%), cụm nội dung căn giữa theo chiều cao khả dụng bằng ScrollView flexGrow, gap16, padding dọc32 và safe area; màn thấp vẫn cuộn. Android KeyboardAvoidingView dùng height: ở320dp/fontScale1.3, CTA trước đó bị bàn phím che; sau sửa cuộn được đầy đủ sáu ô, xác nhận/resend/back. Native TextInput phủ vùng sáu ô thay input1×1: chạm lại sau Android Back mở được bàn phím thật. Không đổi deadline, cooldown, intent/generation, recovery hoặc idempotency.
- Nút bánh răng thuộc Expo Dev Menu, không thuộc app. Dùng launch override `__expo_disable_fab=1` trong process QA; chức năng Dev Menu còn nguyên, không sửa native config.
- MUI-10/11: Reporter shell/header/dock và cả10 route dùng palette/tokens Warm có phạm vi; shared Button/InputField/SafeAreaScreen mặc định cũ được giữ. Crew dock và CrewPhotoInfo không phải Reporter giữ presentation cũ.
- Form phản ánh: `0/2 ảnh`, `0/1.000 ký tự`; card/padding/border thống nhất; lỗi tại khối tương ứng; lỗi thiếu ảnh được xóa khi đã chụp ảnh chính hợp lệ. Phần trăm chỉ thể hiện bytes upload thực, verification/readback là trạng thái không có phần trăm giả.
- Camera chính/bổ sung: trạng thái xử lý nằm ngay sau header, căn giữa, chữ trắng/nền tối bán trong suốt, không đẩy nút chụp. Không đổi capture/GPS/checksum/vault/lifecycle.
- Giữ endpoint, API/body, role/session/guards, journal/replay, version/ETag, private media và security. Không chỉnh API/store/native/font loader, BE/Web hoặc dữ liệu OPPO.

## Android / HTTP đã thực hiện

Chỉ Pixel Dev Client + Metro8081 + BE3886427/Docker18181/Mailpit local; không phải standalone mới.

| Nhóm | Kết quả runtime và evidence trong evidence root |
|---|---|
| Login/recovery | Login Warm, nhánh nhân viên chỉ hướng dẫn liên hệ quản trị; `after-auth-login.png`, `after-auth-employee-recovery.png` |
| Register | Inline invalid + keyboard; đăng ký QA local thật và nhận Mailpit; `after-auth-register-invalid-keyboard.png` |
| OTP | Countdown, resend, sai mã và xác thực mã mới nhất thật → Reporter Home; `after-auth-otp-verified-reporter.png`. Bố cục cuối: `after-auth-otp-balanced.png`; thiếu phiên và CTA recovery: `after-auth-otp-missing-recovery.png` |
| Password | Form đổi mật khẩu, inline invalid, keyboard/scroll; reset202 conditional ACK, invalid OTP/password; `after-auth-password-invalid-keyboard.png`, `after-auth-reporter-reset-ack.png`, `after-auth-reset-invalid-keyboard.png`. Không đổi mật khẩu của fixture dùng chung |
| Home/report/capture/uploads | Cả4 route đã xem runtime; inline invalid, camera thật trong virtual room, trạng thái ảnh và gửi; `after-reporter-home.png`, `after-reporter-report-refined.png`, `after-reporter-capture.png`, `after-reporter-uploads.png`, `after-reporter-camera-processing.png` |
| Track/detail/supplement | Gửi đúng1 phản ánh QA mới gồm2 ảnh, readback15:20 ngày03/12; đúng1 bổ sung gồm1 ảnh, readback15:29. `after-reporter-track.png`, `after-reporter-submitted-detail.png`, `after-reporter-supplement-readback.png` |
| Viewer/metadata | Mở ảnh/zoom và thông tin GPS thật, không đổi accuracy; `after-reporter-image-viewer.png`, `after-reporter-photo-info.png` |
| Feedback/account/profile | Cả3 route đã xem; giữ feedback unavailable; thông tin QA được che trong ảnh account/profile. `after-reporter-feedback.png`, `after-reporter-account.png`, `after-reporter-profile.png` |

- Fixture owned cũ `c22c82b0-26de-427d-8d49-541802690ad9` được giữ; không replay pending lịch sử hoặc reset dữ liệu.
- Mailpit có recipient casing khác nhau giữa mail đăng ký/resend. Bộ lọc công cụ QA ban đầu chọn mail cũ; sửa thành so sánh email không phân biệt hoa/thường rồi mã mới nhất verify thành công. Đây là lỗi chọn evidence của công cụ QA, không sửa logic app vì việc này. Không lưu OTP/password/token trong worklog hoặc ảnh nghiệm thu.
- Responsive đã kiểm Pixel bằng display override:320dp/1.15 home/report/camera/detail/supplement;360dp/1.15 supplement;390dp/1.15 home/account/profile;430dp/1.15 password;411dp/1.0 report keyboard/ẩn dock/CTA. File `responsive-320-115-home.png`, `responsive-320-115-report.png`, `responsive-360-115-supplement.png`, `responsive-390-115-home.png`, `responsive-430-115-password.png`.
- OPPO/iPhone/Android9 rendering: NOT_VERIFIED trong lượt này. Không suy tương thích thiết bị thật từ display override Pixel. NATIVE_ACCEPTANCE_VERIFIED=false.

## Quality gates / self-review

- `npm run typecheck`: exit0 sau sửa OTP input cuối. `git diff --check`: PASS; cảnh báo LF/CRLF không phải lỗi nội dung.
- Full regression chạy đúng1 lần: `node --test --test-concurrency=4 tests/*.test.cjs`:2599 total,2577PASS,22FAIL; xem `regression.log`. Không gọi lần chạy này là toàn xanh.
- Sau cập nhật assertions presentation cũ và token stubs trong harness, focused follow-up88/88PASS (`focused-followup.log`) bao phủ tất cả22 lỗi nêu trên: Button4, CrewPhotoInfo6, mounted G5publication5, RPT01login1, submission labels6. Không giảm guard/assertion nghiệp vụ để che lỗi; chưa chạy lại toàn bộ suite sau chỉnh harness theo yêu cầu tiết kiệm tài nguyên.
- `node --test tests/register-password-visibility.test.cjs tests/dot-a-auth.test.cjs tests/package45-auth.test.cjs tests/reporter-modern-ux.test.cjs tests/reporter-ui02.test.cjs tests/dot-b-camera.test.cjs tests/ui-parity-p0.test.cjs`:59/59PASS (`refinements-focused.log`).
- Sau sửa xóa lỗi thiếu ảnh: `node --test tests/reporter-modern-ux.test.cjs tests/reporter-ui02.test.cjs tests/dot-b-camera.test.cjs`:30/30PASS (`final-report-focused.log`).
- Sau sửa input OTP: `node --test --test-concurrency=1 tests/package45-auth.test.cjs tests/dot-a-auth.test.cjs`:24/24PASS (`otp-final-focused.log`). Tái dùng các kết quả không bị thay đổi source, không chạy lại full chỉ để commit.
- Review diff/action matrix: không mất CTA/quyền/navigation; MaterialIcons và native font fix giữ nguyên. Quét icon/UD06 runtime không có match cấm; privacy scan cuối chỉ ghi vị trí nếu phát hiện, không in secret.
- Self-review IMPLEMENT_AND_SELF_REVIEW, không gắn nhãn independent review.

## Giới hạn và việc cuối checkpoint

- Không thực hiện reset mật khẩu thành công hoặc thay đổi forced-password của nhân viên dùng chung; presentation form được kiểm trên Pixel, forced guards/API không đổi và có regression hiện hành. Không coi đây là nghiệm thu mutation forced-password mới.
- Khi override density, Activity/JS Dev Client khởi tạo lại, làm mất recovery chỉ giữ trong bộ nhớ; đây là giới hạn process restart đã có, không thay auth persistence trong task UI. Dev-only cảnh báo linking sau recreation không tái hiện sau fresh bundle; không sửa navigation ngoài phạm vi.
- Hoàn tất OTP màn hẹp/chữ lớn và expired recovery.16:44:56 ngày03/12: hết hạn thật theo server, warning rõ, CTA Đăng ký lại mở form giữ email ban đầu và hướng dẫn dùng password ban đầu. Evidence after-auth-otp-expired.png và after-auth-otp-expired-recovery.png. Không SQL/chỉnh giờ/fixture lặp. Pixel đã khôi phục1440×3120/density560/fontScale1.0 qua adb readback.
- Tài nguyên gần checkpoint: C2,152,116,224B/D40,187,035,648B trống; RAM1,051,248KiB. Không build/emulator mới, không xóa cache/đổi pagefile/di chuyển dữ liệu. Số cuối và cleanup ghi sau nghiệm thu.

## Final focused verification / design QA

- Sau thay Android keyboard avoidance: `npm run typecheck` exit0 (`typecheck-final.log`); `node --test --test-concurrency=1 tests/package45-auth.test.cjs tests/dot-a-auth.test.cjs`:24/24PASS (`otp-keyboard-focused.log`). Không có source thay đổi sau kết quả này.
- Pixel320dp/fontScale1.3 thực tế: `responsive-320-130-otp.png`, `responsive-320-130-otp-keyboard.png`; logo88dp, nội dung cân giữa khi đủ chiều cao và cuộn được khi bàn phím mở. Email fixture đã che, không có mã/password/token.
- Product Design visual self-review trên ảnh thực tế cùng lượt: report có counter đúng khối/card/border/CTA; camera có status dưới header và shutter cố định; OTP keyboard có đủ input/CTA bằng scroll. Không suy WCAG/screen-reader compliance đầy đủ từ screenshot.
- Metro cũ bị treo khi display override. Khởi động lại Metro8081 một worker bằng process-only EXPO_OVERRIDE_METRO_CONFIG loại .cache khỏi crawl; cấu hình tạm nằm evidence root, không thay tracked config. Fresh bundle2247modules thành công; MetroPID27480. Giữ config tạm khi process đang dùng.
- Quét472 dòng thêm trong tracked diff: không có literal Bearer/JWT/AWS key/private key/signed URL. Review AuthNotice mới chỉ giữ disclosure mã đối soát.

- Cleanup đúng ảnh tạm/trùng của lượt chạy: after-supplement-camera-processing.png1,615,827B (thực tế chỉ ready, không dùng chứng minh processing); after-reporter-supplement-draft.png191,461B; final-otp-state-check.png391,978B. Tổng2,199,266B. Không xóa cache/dependency/APK/fixture/journal.

## Local checkpoint handoff

- MUI-03 Auth + shared opt-in foundation: commit51cd306. MUI-10 (home/report/capture/uploads + scoped shared presentation): commit9d268e4. MUI-11 (track/detail/supplement/feedback/account/profile) and final scoped design QA: this commit. All14 assigned routes have runtime evidence; no push.
- Resource end-of-acceptance: C1,049,726,976B/D40,070,508,544B free; RAM2.39GiB available. Initial C8,067,452,928B/D41,065,603,072B; no bulk cleanup/move/pagefile change. C remains low; no heavy build/test started.
- Docker sandbox API/SQL/Mailpit healthy; MinIO running. Metro8081 runningPID27480. Existing Pixel Dev Client, no native/APK build.
- NOT_RUN/NOT_VERIFIED: real OPPO/iPhone, Android9 rendering, successful password-reset mutation/employee forced-password mutation, exhaustive screen-reader/landscape. Legacy logic evidence reused where code unchanged. This closes only assigned Auth/Reporter presentation checkpoint, not whole Warm Minimalism or native acceptance.

## Login final polish — owner review 03/12/2026

- Mode: IMPLEMENT_AND_SELF_REVIEW; baseline main `9945dc2`, origin/main fetched, ahead4/behind0 before this checkpoint. Scope: Login presentation, two related test files and this worklog only. Ten unrelated Knowledge Space tracked WIP files and existing untracked artifacts are preserved and excluded from staging.
- Logo64 → 96dp in a104dp container, retaining image aspect ratio. ScrollView uses flexGrow1/justifyContent:center and gap16, so the whole content group balances within available height and scrolls when taller. Header uses gap8; local input margin12 and removal of redundant recovery-button margin reduce form whitespace. No large fixed top margin or global font-scaling override.
- Main Login Android KeyboardAvoidingView uses height; iOS keeps padding. Recovery modal and all Auth handlers, API, routing, session/security guards, validation, MaterialIcons/Roboto/native font loading remain unchanged. Reporter/Crew/Operator source is untouched.
- Focused command: `node --test --test-concurrency=1 --test-name-pattern "Login|LOGIN-UI-01" tests/login-ui01.test.cjs tests/package45-auth.test.cjs`:11/11PASS. Updated presentation assertions retain business assertions for password visibility, role routing, duplicate requests, stale responses, recovery and errors. `npm run typecheck`:exit0. `git diff --check`:PASS. Logs are in the evidence root below. No full regression/native build; owner explicitly limited this checkpoint to focused checks under low disk/RAM.
- Runtime: existing Pixel API34 Dev Client on emulator-5554 + Metro8081, current JS source. Default411dp/fontScale1.0; display overrides320/360dp at1.3 with top/bottom scroll;430dp at1.3. Labels/portal/register wrap without overlap; at320dp/1.3 with actual keyboard open, password field/Login CTA/recovery can be scrolled above the keyboard. No credential entry or new Auth mutation was needed for layout checks.
- Evidence root: `.cache/login-final-polish-20261203/` (excluded from Git). Before: `before-login.png`. After: `after-login-411-100.png`, `after-login-320-130-top.png`, `after-login-320-130-bottom.png`, `after-login-320-130-keyboard.png`, `after-login-360-130-top.png`, `after-login-360-130-bottom.png`, `after-login-430-130.png`.
- Density changes recreate the Dev Client Activity and can expose the pre-existing development-only linking/multiple NavigationContainers LogBox warnings. Overlays were dismissed for UI inspection; this checkpoint does not claim to fix these warnings or navigation. Pixel restored and read back: physical density560, font_scale1.0; RoadGuard MainActivity foreground. No OPPO access, APK build or Docker changes.
- Storage/RAM: start C1,063,436,288B/D40,068,653,056B free, RAM approximately0.79GiB; closeout C1,213,440,000B/D40,065,507,328B free, RAM1,177,740KiB. Evidence/log directory3,074,171B including one current-run keyboard diagnostic. No cache/data deletion, source backup, bulk move, pagefile change or extra emulator. C remains low; no heavy job started.
- NOT_VERIFIED: OPPO/Android9/iPhone, landscape, exhaustive screen-reader and iOS keyboard behavior. Pixel display overrides are emulator evidence only. NATIVE_ACCEPTANCE_VERIFIED=false. One local Login checkpoint; no push.
