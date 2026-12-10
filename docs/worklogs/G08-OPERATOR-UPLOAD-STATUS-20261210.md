# G08 — Trạng thái nộp video khảo sát

- Phạm vi: `IMPLEMENT_AND_SELF_REVIEW`, chỉ sửa hiển thị trên Mobile Operator theo cập nhật của owner ngày 10/12/2026.
- Mốc đối chiếu: FE `main` tại `a91042b`; BE `ea3b0d50e4e81a461c9b7680afb375d0ad3f424e`, chỉ đọc.

## Phát hiện và thay đổi

Màn nộp video dùng cùng danh sách journal để hiển thị phiên đang xử lý và phiên đã xác nhận hủy. Khi hai phiên cùng tồn tại, màn hình vừa báo hủy vừa mời tiếp tục gửi. Khi gửi thất bại, thẻ tiến trình chỉ báo chung; lỗi PUT ở dịch vụ lưu tệp còn có thể bị hiểu nhầm thành lỗi quyền nộp nhiệm vụ của API.

`app/(drone)/upload.tsx` tách phiên đã hủy khỏi phiên hiện hành và giữ lịch sử ở mục Đồng bộ. Màn hình hiển thị nguyên nhân và bước tiếp theo cho các lỗi đã nhận diện, phân biệt gián đoạn kết nối, lỗi lưu tệp, quyền API và yêu cầu hủy chưa có kết quả. Giữ nguyên journal, cơ chế retry/đối soát, điều kiện xác minh tệp và đọc lại hồ sơ.

## Bằng chứng và giới hạn

- Android do owner kiểm tra: nhiệm vụ `34243860`, clip `1123-part-00-studio-02.mp4` hiển thị 0%, 44%, 100% chờ xác minh rồi “Đã gửi dữ liệu”. Clip trên điện thoại lúc gặp lỗi là `1123-part-00.MP4`. Chưa xác định nguyên nhân lần gửi trên điện thoại.
- Ubuntu trước lượt gửi của owner: GET danh sách nhiệm vụ, chi tiết nhiệm vụ, drone hợp lệ và danh sách dataset trả HTTP 200; nhiệm vụ `ACCEPTED`, ETag khớp version, có một drone hợp lệ và chưa có dataset tại thời điểm đọc.
- Android trên bản sửa và HTTP đọc lại sau gửi: `NOT_RUN`. Owner tự thử lại clip; Codex không gửi hoặc hủy clip thật, không sửa fixture hay ghi đè hồ sơ.

## Kiểm thử logic

- Windows, Node.js `v22.15.1`: `npm run typecheck` — PASS.
- `node --test --test-concurrency=3` trên các `tests/*.test.cjs` có tên khớp `drone|operator|upload` — PASS 589/589. Gồm bốn ca mới trong `tests/package6-drone-recovery-ui.test.cjs`: tách phiên hủy, thông báo mất kết nối, phân biệt lỗi lưu tệp với lỗi quyền API, không lộ chẩn đoán và không nộp tệp chưa xác minh.
- `node --test --test-concurrency=4 tests/*.test.cjs` — 3076/3077 đạt. Ca lỗi có sẵn ở `tests/crew-l10n-followup.test.cjs:74`: harness thực thi mapper Crew cô lập nhưng không nạp `repairDraftInputMessage`. Tái hiện riêng trên source/test giống HEAD. Ngoài phạm vi Operator.
- `git diff --check` và rà nội dung nhạy cảm trong các dòng thêm — PASS.
