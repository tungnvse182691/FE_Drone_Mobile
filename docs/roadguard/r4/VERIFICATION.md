# Xác minh bộ bàn giao

## Lượt 1 · Quy tắc và nguồn BE

Đối chiếu R3 với tài liệu đã chốt và controller/repository B4–B6 trên nhánh `anh`, HEAD `add85b31`, cùng thay đổi đang có trong worktree. Giữ nguyên mã thao tác R3. Bổ sung W43/W44 cho rút và tái phát, W45/W46 cho công bố và đọc Case, `confirmDroneStrips` cho B6 mock. Điều chỉnh liên kết Web ↔ Mobile ở Case, nguồn ảnh, duyệt NORMAL, vòng xác minh và công bố Reporter.

Đối chiếu tĩnh điểm nối ở Web `39f8ec8` và Mobile `58ad3b9`. Tên module là gợi ý cho team FE kiểm lại trên nhánh họ sẽ tích hợp.

## Lượt 2 · Hợp đồng và fixture

- Web có 47 operation, 13 màn và 50 kịch bản. Mobile có 33 operation, 19 màn và 45 kịch bản.
- Hai tài liệu hợp lệ theo OpenAPI 3.0.3. Kiểm ID trùng, schema reference, liên kết thao tác trong màn hình và kịch bản, tên example, ví dụ request/response và các liên kết Markdown.
- Kiểm M07 hai nhánh xác minh FIELD và NORMAL, payload trộn hai nhánh bị loại và giới hạn ảnh theo từng bộ tại 2, 3, 4, 5, 6 ảnh. Kiểm fixture M08/M10 gửi đúng tập ID NORMAL của vòng.
- Fixture B5 có trạng thái đồng bộ trước khi nộp vòng, duyệt lại và mở vòng mới. Fixture B6 có xác nhận bề rộng và xung đột khi clip bị thay.

## Phạm vi đã chạy

`CURRENT_VERIFIED` · Các phép kiểm hợp đồng và fixture ở trên chạy trong lượt đóng gói. Hồi quy BE B5 trước đó đạt 36/36 trên SQL Testcontainers, gồm ca từ lập và giao gói tới nghiệm thu và đọc tiến độ Reporter. Kết quả SQL đến từ build thử riêng, tách source/test Drone B6. Test native, trình duyệt, triển khai server, dữ liệu chính thức và chạy B6 thực tế đang chờ môi trường tích hợp của team.


## Rà soát bản chờ gửi ngày 14/12/2026

- Nguồn BE được đọc từ worktree `roadguard-be-analysis-1213`, nhánh `anh` tại `add85b31` cùng thay đổi cục bộ. Bản đóng gói tài liệu nằm trong worktree `roadguard-report-matches` tại `7cbe920c`. Phạm vi thay đổi của bản bàn giao chỉ nằm trong thư mục này.
- Lượt 1 kiểm giới hạn tối đa 5 ảnh trong `CrewResultRules` và hợp đồng M07. Làm rõ thao tác thay ảnh mờ trước nộp, W31 nghiệm thu trong gói, W45 công bố cho Reporter. Đối chiếu W39, W32, M15, M16 và M18 với controller cùng quy tắc lý trình B6.
- Lượt 2 chạy `openapi-spec-validator` và `openapi-schema-validator` qua Python. Hai OpenAPI hợp lệ, 980 ví dụ request/response đạt schema. Đã kiểm ID, method/path trong hai chỉ mục, liên kết UI flow và 95 kịch bản, 39 liên kết Markdown, và 65 phép kiểm biên số ảnh M07 trên fixture.
- Ca dữ liệu B6 9 km khớp giữa W39, W32, M15, M16 và M18. Kiểm riêng dải bổ sung, thiếu dải và mã chặng gắn clip. Đây là xác minh hợp đồng và fixture. Giao diện thực, độ phủ video 9 km và bản server còn chờ nghiệm thu tích hợp.
- Ghi nhận SQL B5 36/36 đến từ đợt trước trong `docs/superpowers/plans/2026-12-14-rc4-b5.md`. Bản cập nhật tài liệu chưa có review ngoài repo hoặc kết quả chạy Web/Mobile thực tế.
