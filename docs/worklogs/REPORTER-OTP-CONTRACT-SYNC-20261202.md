# Reporter OTP contract sync — 02/12/2026

Checkpoint `IMPLEMENT_AND_SELF_REVIEW`, môi trường local. API Docker đã cập nhật và đang dùng để nghiệm thu HTTP, Mailpit và Pixel. Baseline FE `5e1ad9f` ở `main`, ahead 5 / behind 2 so với `origin/main`. Mười file WIP ngoài phạm vi có hash trùng với preflight.

## Backend và sandbox

- `develop` local từ `57f5e284ce8b38fb036c92e909b99d10fdc4c376` merge commit OTP `3c29e1f933b5c880932e73b68ba472d66122ec4d` thành `3886427274263c0531af23291e01d7154faa08a8`. Hai parent và tree `a1f47600d214e587c5998ce6d03a1ef9849ab21d` khớp kết quả kiểm tra. BE ahead 23 / behind 0, giữ nguyên ba seed file untracked. Lịch sử ở local.
- Chỉ build target `api` từ `Dockerfile.Handoff` với `--pull=false`, tái sử dụng SDK/runtime cache. Runtime chạy `roadguard-crew-sandbox-api:develop-3886427`, image `sha256:659a5a0b671117e8ced75e1694a863bf31c06269154ea4cf0a94689e33ca49fb`. Label OCI và upstream khớp hai SHA trên. Swagger runtime có `RegistrationIntentResponseDto.expiresAt` kiểu `date-time` và status register/resend/verify 202/202/200.
- Tái tạo riêng API với chuỗi 18 Compose file cũ và overlay `.cache/reporter-otp-contract-sync-20261202/compose.api.yaml`. API health, Swagger, MinIO live/ready và Mailpit ready đều HTTP 200, truy vấn SQL kiểm tra đạt. ID, thời điểm khởi động và mount của SQL/MinIO/Mailpit cùng fingerprint tám tập dữ liệu fixture khớp trước/sau rollout. Port, mount và môi trường API giữ nguyên.
- Delta BE không có migration, snapshot, Dockerfile hoặc Compose. SQL vẫn có 20 migration, mới nhất `20261128023637_SurveyWarrantySchedule`. Backup `/var/opt/mssql/backup/crew-before-3886427-20261202T164047Z.bak` (142.737.408 B) chạy `COPY_ONLY, CHECKSUM` và qua `RESTORE VERIFYONLY WITH CHECKSUM`. Chưa diễn tập restore. Giữ rollback image `develop-57f5e28` (`sha256:0c0a36ee88af1a34201ac88a746675fc826ea21cd05e4aa26b3851e586875ef7`) và chuỗi Compose trước khi thêm overlay.

## FE và contract

- `src/api/reporterApi.ts` và `src/api/reporterOtp.ts` xác thực payload 202, parse `expiresAt` UTC và tính hai mốc riêng cho expiry/cooldown. Ước lượng clock skew theo HTTP `Date` khi có header hợp lệ, trừ thêm ngân sách độ trễ đã đo. Khi thiếu header, ước lượng dựa trên đồng hồ thiết bị và độ trễ. Verify 200 vẫn dùng token/user hiện hành.
- `app/(auth)/register.tsx` chuyển mốc thời gian sang màn OTP và hỗ trợ điền lại email khi đăng ký lại. `app/(auth)/otp-verify.tsx` tính lại countdown khi foreground, khóa thao tác mới sau expiry, xử lý resend theo generation và bỏ qua phản hồi đã mất scope. Người dùng có thể đối soát yêu cầu verify đã gửi bằng đúng key/body trong cùng tiến trình. Lượt này chỉ giữ thông tin nhạy cảm trong bộ nhớ khi cần replay, vì vậy replay qua lần tắt tiến trình chưa được hỗ trợ.
- Ánh xạ theo cặp HTTP status và `ProblemDetails.code`: `400/registration_otp_invalid`, `400/validation_error`, `404/not_found`, `409/registration_intent_consumed`, `410/registration_otp_expired`, `429/registration_otp_attempts_exceeded`, `429/validation_error`, `409/duplicate_request`, `409/identity_email_conflict`, `503/internal_error`. Dùng `Retry-After` hợp lệ khi có và lọc correlation ID trước khi hiển thị. UI giữ phản hồi opaque và không diễn giải 202 là bằng chứng tài khoản được phục hồi.
- HTTP thật với fixture riêng xác nhận verify/resend trên intent hết hạn trả `410/registration_otp_expired`. Đăng ký lại bằng email và mật khẩu ban đầu cấp intent mới, giữ user/profile/ReporterType dù payload thử dùng hồ sơ khác. Intent cũ tiếp tục trả 410. Verify intent mới và exact replay sau consumed đều trả 200. Dùng key mới với intent đã dùng trả `409/registration_intent_consumed`.
- Tài khoản Active vẫn nhận phản hồi 202 và Mailpit nhận thư cho intent opaque. Đối chiếu SQL chỉ đọc thấy intent mới có `UserId=NULL`. Verify bằng mã của chính thư đó trả `400/registration_otp_invalid`, không trả user hoặc token. Bộ kiểm ban đầu giả định sai rằng intent opaque không gửi thư. Chỉ chạy bổ sung trên intent đã tạo để kiểm đúng hợp đồng, dùng cùng fixture.
- Exact verify replay sau expiry đã đối chiếu source và controlled-clock tests ở BE. SMTP 503 có thể xảy ra sau khi intent đã lưu theo source. Hai trường hợp này chưa chạy HTTP riêng trong sandbox có Mailpit khỏe.

## Kiểm chứng và bàn giao

| Lớp | Kết quả |
| --- | --- |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit`, exit 0 |
| Targeted | 114 test qua trên 6 suite: `dot-a-auth`, `package45-auth`, `final-reporter-hardening`, `dot-c-account-otp-retention`, `fix01-ui`, `t01` |
| Diff và quyền riêng tư | `git diff --check` qua. Rà thay đổi OTP theo phạm vi, gồm thông tin xác thực, log, route, storage và correlation ID |
| HTTP và Mailpit OTP | Đã kiểm register, cooldown, resend, verify, mã cũ sau resend, hết hạn, đăng ký lại, opaque, same-key replay và key conflict. Bằng chứng đã lọc thông tin nhạy cảm trong `.cache/reporter-otp-contract-sync-20261202/http-results.json` |
| Android Pixel | `ANDROID_E2E_VERIFIED` cho luồng chính trên Pixel 6 Pro `emulator-5554`, Android 14/API 34, RoadGuard Dev Client debug x86_64, API 18181 và Metro 8081 qua ADB reverse. Đã kiểm đăng ký, Mailpit, hai countdown, mã sai, resend xóa mã đã nhập và cấp deadline mới, background/foreground giảm đúng 27 giây, expiry tự nhiên, đăng ký lại bằng thông tin ban đầu và xác thực mã mới vào Reporter |
| Full regression | `NOT_RUN`. Dùng kết quả TypeScript và 114 test chọn lọc đã có cho cùng source, ưu tiên RAM cho nghiệm thu Pixel và API |
| FE commit | Source, regression tests và worklog thuộc cùng checkpoint local trên `main` |

Màn đăng ký lại điền email và yêu cầu nhập lại mật khẩu. Lượt nhập ban đầu trên Pixel dùng giá trị không khớp với mật khẩu fixture và nhận lỗi validation. Sau khi đối chiếu mật khẩu ban đầu với dữ liệu sandbox bằng truy vấn chỉ đọc, tiếp tục trên cùng fixture đã hết hạn. Mailpit nhận thư cho intent mới. SQL đọc lại thấy hai intent, một liên kết tài khoản và một đã xác thực email. Intent cũ đã hết hạn và bị gỡ liên kết đúng nhánh recovery trong BE. Màn Reporter hiển thị hai thao tác gửi phản ánh và xem phản ánh đã tạo.

Đã soát năm ảnh Pixel trong `.cache/reporter-otp-contract-sync-20261202/` gồm `01-countdown.png`, `02-after-resend.png`, `03-expired.png`, `04-recovery.png` và `05-reporter-home.png`. Các ảnh chỉ dùng fixture sandbox và không chứa mật khẩu, OTP hoặc token.

Các nhánh not-found, consumed và attempts exceeded có bằng chứng HTTP. Mất mạng, chạm đúp khi request đang gửi và replay qua lần tắt tiến trình chưa được kiểm trực tiếp trên Pixel. Tại lúc bàn giao, API Docker HTTP 200 và Metro 8081 đang chạy.

Trước → sau lượt cập nhật API và nghiệm thu Pixel, C 9.929.523.200 → 9.839.669.248 B, D 42.574.934.016 → 41.901.895.680 B, RAM khả dụng 1.942.624 → 1.223.464 KiB. Dọn ba script tạm `capture.py`, `http_otp.py` và `rollout.py` sau khi sử dụng, tổng 14.162 B. Giữ năm ảnh, các JSON bằng chứng, overlay Compose đang dùng, backup SQL đã kiểm và image rollback. Không tạo APK, video hoặc log ở root. `NATIVE_ACCEPTANCE_VERIFIED=false`.
