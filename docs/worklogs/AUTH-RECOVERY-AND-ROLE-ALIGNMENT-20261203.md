# Khôi phục đăng ký và phân luồng quên mật khẩu

Ngày 03/12/2026, checkpoint `IMPLEMENT_AND_SELF_REVIEW`. FE Mobile bắt đầu ở `55fe7ba` trên `main`, ahead 0 / behind 0. Nghiệm thu local với API Docker `develop-3886427`, health HTTP 200, Mailpit và Pixel 6 Pro Dev Client `emulator-5554` (Android 14/API 34). Metro 8081 và API 18181 kết nối qua ADB reverse.

| Mục | Nguyên nhân và thay đổi | Bằng chứng |
| --- | --- | --- |
| AUTH-01 | Màn đăng ký không có đường quay lại intent còn hạn. Giữ intent, email, deadline và cooldown từ API-010/011 theo cùng ngữ cảnh đăng ký. CTA **Tiếp tục xác thực** mở intent đã xác nhận. API-011 thay thế context khi server xác nhận thời hạn mới hơn. | Pixel quay lại đăng ký, mở OTP lần nữa, số thư Mailpit giữ nguyên ở 1, xác thực và vào Reporter. Test kiểm generation sau resend, foreground/expiry, sai scope và dọn context khi hoàn tất. |
| AUTH-02 | Mất phản hồi API-010 khiến form chặn khi người dùng đổi dữ liệu. CTA **Kiểm tra lần đăng ký trước** dùng đúng key và payload đang giữ trong RAM. Lỗi validation hoặc identity trên lần gửi đầu trả lại form. Kết quả chưa rõ giữ nguyên lệnh. Response đến muộn chỉ cập nhật scope còn hợp lệ và điều hướng khi màn còn focus. | Pixel mất kết nối API khi gửi, hiện CTA phục hồi, sau khi khôi phục kết nối chỉ xuất hiện một thư đăng ký. Đây là kiểm tra gián đoạn kết nối trước khi API nhận yêu cầu. Exact replay sau khi server đã ghi nhận được đối chiếu bằng test và bằng chứng HTTP đã có. |
| AUTH-03 | Login từng mở trực tiếp form reset Reporter cho mọi người. Lựa chọn **Nhân viên** chỉ hướng dẫn liên hệ quản trị viên hoặc giám sát viên. Lựa chọn **Người phản ánh** mở form hiện có với thông báo có điều kiện của API. | Pixel hiển thị hai nhánh, test xác nhận nhánh Nhân viên không gọi API. Reporter QA nhận mã qua Mailpit, đổi mật khẩu và về login. Đăng nhập HTTP bằng mật khẩu mới trả 200. Crew và Drone Operator sandbox đều nhận 202 body rỗng, không có thư mới cho hai tài khoản. |

## Contract và vòng đời

- Đối chiếu `deploy/fe-handoff/REPORTER-REGISTRATION-OTP.md` và `deploy/fe-handoff/REPORTER-PASSWORD-RESET.md` tại BE `3886427`. Kết quả HTTP API-010/011/012, replay và expiry ở [checkpoint OTP trước](REPORTER-OTP-CONTRACT-SYNC-20261202.md) và `.cache/reporter-otp-contract-sync-20261202/http-results.json` được tái sử dụng cho contract hiện hành.
- Back trong app giữ context còn hạn. Background/foreground cập nhật thời gian còn lại từ deadline đã xác nhận. Khi hệ điều hành kết thúc tiến trình, dữ liệu trong RAM mất. Luồng cũ hướng dẫn đăng nhập nếu đã xác thực, hoặc đăng ký lại bằng email và mật khẩu ban đầu khi mã hết hạn. Contract hiện tại không cung cấp GET lấy lại intent.
- Payload đăng ký chỉ giữ trong RAM khi cần gửi hoặc đối soát cùng lệnh. Route OTP chỉ mang `intentId`. Xác thực đến muộn sau khi rời màn không tạo session tại màn cũ. Lệnh verify đang đối soát vẫn có thể dùng chính key và OTP cũ theo contract, kể cả khi server đã dùng intent cho lệnh đó.
- Reset Reporter giữ kiểm tra 202/204 và xử lý 400/422. Lựa chọn tại màn login là hướng dẫn hỗ trợ, không suy role từ email. Không đổi chức năng đổi mật khẩu nội bộ.

## Nghiệm thu và phạm vi

- TypeScript `tsc --noEmit` exit 0. Bộ 10 suite chọn lọc ban đầu 156/156. Lượt full đầu phát hiện test bấm CTA cũ và hai harness thiếu dependency `reporterOtp` đã có từ baseline. Sau khi cập nhật các test đó, ba suite liên quan đạt 67/67.
- Ảnh Pixel ở `.cache/auth-recovery-role-alignment-20261203/`. `01-reset-account-choice.png`, `02-reset-employee-guidance.png`, `03-registration-recovery.png`, `04-registration-continue-otp.png`, `05-otp-reopened.png`, `06-reporter-after-otp.png`, `07-reset-reporter-opaque.png` và `08-reset-return-to-login.png`. Ảnh có trường email đã che dữ liệu fixture. Mã, mật khẩu và token không được đưa vào evidence.
- Các điểm UI đã ghi nhận cho lượt riêng gồm validation từng ô, thứ tự CTA khi OTP hết hạn, trình bày lỗi và mã đối soát, bố cục form quên mật khẩu. Checkpoint này giữ giao diện hiện hành và chỉ thêm control cần cho ba luồng.
- iPhone, Ubuntu và SMTP thật chưa nghiệm thu trong checkpoint local này. `NATIVE_ACCEPTANCE_VERIFIED=false`.

## Kiểm tra trước commit

- Lượt cuối dùng `node --test --test-concurrency=2` với danh sách `tests/*.test.cjs` sắp xếp theo tên, trên Windows tại baseline `55fe7ba` với diff Auth của checkpoint. Exit 0, 2.597/2.597 pass, 0 fail, 0 skip, 392,97 giây. Log `.cache/auth-recovery-role-alignment-20261203/full-final.log`.
- `git diff --check` đạt. Quét thay đổi Auth chỉ phát hiện mã lỗi và mật khẩu giả trong harness. Kiểm lại route, phạm vi actor và môi trường, exact replay, thao tác Back, xác nhận trước khi tạo session và điều khoản phản hồi opaque.
- Trước kiểm thử, C trống 9.223.962.624 B, D trống 41.901.461.504 B và RAM khả dụng 1.652.372 KiB. Sau kiểm thử và dọn tạm, C trống 12.656.721.920 B, D trống 41.897.205.760 B và RAM khả dụng 1.283.312 KiB.
- Đã dọn 39.551.901 B thuộc lượt chạy, gồm script QA, thư mục tạm của hai lượt regression, fixture file, log trung gian và các gói NuGet giải nén tạm. Còn 0 file fixture tạm. Lệnh dọn 8 thư mục rỗng bị công cụ từ chối. Giữ 8 ảnh và log regression cuối trên ổ D, tổng 2.110.111 B.
