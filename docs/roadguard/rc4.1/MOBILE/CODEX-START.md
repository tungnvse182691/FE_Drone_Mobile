> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# RoadGuard Mobile · Khởi động RC4

**Mốc đối chiếu** · main `594e10e5` và BE `355e70da` ngày 14/12/2026. Đặt bốn tệp của gói Mobile cạnh nhau tại `docs/roadguard/rc4/mobile/` trong repo hoặc cho Codex biết đường dẫn đã giải nén. Nếu nằm ngoài repo, yêu cầu Codex đưa ba tệp dữ liệu vào thư mục trên trước khi thêm liên kết. Đừng ghi đè một bản khác khi chưa xem diff.

## Lệnh gửi Codex của nhóm

> Đọc AGENTS.md gốc, quy tắc áp dụng cho thư mục và CODEX-START.md này. Xác nhận đang ở đúng repo Mobile. Kiểm tra git status, HEAD, các thay đổi chưa commit và đối chiếu ba tệp dữ liệu RC4 của Mobile. Đưa openapi.yaml, ui-flow.yaml và test-cases.json vào docs/roadguard/rc4/mobile/ nếu chưa có. Cập nhật AGENTS.md gốc bằng cách thêm khối bên dưới hoặc thay đúng khối cũ cùng dấu mốc. Đọc và bảo toàn mọi hướng dẫn khác, bản sửa của người dùng và cách phân quyền hiện tại. Nếu gặp hai khối, dấu mốc thiếu hoặc quy tắc xung đột, báo rõ điểm vướng trước khi thay phần đó. Không tạo AGENTS.md lồng. Chưa sửa source, chưa gọi API thật, cài gói, commit hoặc push. Kiểm lại đường dẫn, operationId, vai trò và diff. Báo các màn hình tái sử dụng được, thiếu API hoặc quyền gì, việc nào làm được bằng kiểm thử cô lập và thứ tự thực hiện theo tag. Chỉ báo đã cập nhật sau khi xác minh đúng một khối mới.

## Khối đề nghị bổ sung vào AGENTS.md

```markdown
<!-- ROADGUARD-RC4-MOBILE:BEGIN -->
## RoadGuard Mobile · RG-1214-RC4

- Đọc [Mobile OpenAPI](docs/roadguard/rc4/mobile/openapi.yaml), [luồng màn hình](docs/roadguard/rc4/mobile/ui-flow.yaml) và [ca kiểm](docs/roadguard/rc4/mobile/test-cases.json) theo chức năng được giao.
- Tra theo tag → operationId → vai trò → màn hình → điều kiện thao tác → test. Mỗi operationId có một client adapter. Dùng lại cấu trúc của repo. Các tên màn hình là gợi ý, không buộc tạo route mới.
- RC4 là đích thiết kế. Kiểm capability và hợp đồng BE được bàn giao trước khi bật tích hợp. Không suy quyền từ URL hoặc HTTP 200. Không dùng dữ liệu ví dụ làm fallback ứng dụng. Không tự thêm endpoint, đổi enum hay bỏ kiểm quyền.
- Với thao tác ghi, dùng đúng header được khai báo, ETag từ đúng tài nguyên và cùng khóa cho lần gửi lại cùng nội dung. Mất phản hồi phải đối soát. Không kết thúc việc do trễ hạn. Gói NORMAL giao trong hạn giữ khóa tới khi Supervisor xác nhận, kể cả làm lại sau hết bảo hành.
- Tuân thủ docs/specs/00_Governance/01_Authority-and-Source-of-Truth.md. Dùng cơ chế Bearer, khôi phục phiên và chữ ký hiện hữu. Ghi PRODUCT_SOURCE_GAP khi source lệch đích. Không phát lại FIELD_ACCEPT. Không dùng quyền hiện hành làm bằng chứng BE đã hỗ trợ đích.
- Crew nhận online trước khi làm offline. Đổi người một lần nếu chưa nhận, B chỉ nhận. Với RC4, Fast Track đủ điều kiện ngay tại chỗ không cần phiếu sửa tạo trước. Dùng bản ghim lúc giao, bỏ trần 24 giờ và không tự bỏ hồ sơ sau 72 giờ.
- Bảo toàn hàng chờ qua khởi động lại, khóa theo tài khoản, nhiệm vụ, phân công và vòng. Ảnh Crew đi qua nguồn ký, M31 và M30. Không tự tạo chữ ký, GPS hay biên nhận. Không gửi Bearer tới URL ký. Tách kho ảnh Reporter và Operator.
- Khi bàn giao ghi SHA, tag, mã thao tác, màn hình, ca đã chạy và điểm chưa xác minh. Tách kết quả kiểm mẫu khỏi HTTP thật.
<!-- ROADGUARD-RC4-MOBILE:END -->
```

## Thứ tự dựng giao diện đề xuất

1. Crew nhận online và lưu gói đúng người, đúng vòng. A01, A14, A17, A40 và A45.
2. Thực địa, đo, tính thể tích, chụp và giữ nguồn ảnh. Thử cả chuyến không phát hiện. A07–A09, A23–A26, A30–A31.
3. Đồng bộ ký, mất phản hồi, tắt ứng dụng rồi mở lại. Thử NORMAL vòng hai khi bảo hành đã hết. A10, A15, A18, A22, A32, A34, A38, A48.
4. Reporter tạo và bổ sung trên cùng mã, đọc tiến độ nhiều lỗi. A11, A33, A43. Operator nhận hoặc từ chối, tải và thay một chặng. A12, A46, A49.

## Cách đọc một chức năng

Chọn dòng bên dưới. Mở `ui-flow.yaml → screens` theo id. Đối chiếu `existingFilesToInspect` với nhánh đang làm. Dùng `onEnter` sau khi đã có ID và quyền. Tạo điều khiển theo `actions[].event`, `roles` và `guard`. Chuyển đến `to` sau thành công. Với `kind=local`, chỉ đổi trạng thái giao diện. Các chuỗi workflows mô tả hành trình có thể đi qua nhiều vai trò.

Tra `operationId` trong OpenAPI. Đọc parameters, security, requestBody nếu có, responses, headers và mã lỗi. Đường dẫn đã chứa /api/v1. Dùng schema cho kiểu dữ liệu, examples cho test cô lập. Không dùng example.invalid làm host thật. Dữ liệu test giữa các ca độc lập. Khi ghép bước phải truyền ID, ETag và quyền từ phản hồi trước. Trong test-cases.json, số thứ tự bỏ qua là bước của vai trò ở nền tảng khác.

| Cụm chức năng | Mã thao tác | Màn hình |
|---|---|---|
| Nhận việc và tải gói | M01, M02, M03, M04, M05, M06 | tasks, task, bundle |
| Kết quả và đồng bộ | M07, M08, M09, M10 | queue, task, finish |
| Phản ánh Reporter | M11, M12, M13, M14 | reportForm, tracking |
| Chuyến bay và độ phủ | M15, M16, M17, M18, M19, M32 | missions, mission, leg, coverage |
| Tệp Reporter | M20, M21, M22, M23, M24 | reportUpload |
| Tệp hiện trường và Drone | M25, M26, M27, M28, M29 | video, media |
| Nguồn ảnh Crew | M30, M31, be_post_projects_projectId_offline_sync | media, queue |

## Kiểm tra sau khi lập trình

Chạy `npm run typecheck` và test logic theo script của repo. Thử riêng trên thiết bị với quyền GPS, máy ảnh, chế độ máy bay, ngắt tải, khởi động lại và đổi tài khoản. Ghi riêng kết quả HTTP và thiết bị. Luôn thử dữ liệu trống, đang tải, mất quyền, xung đột, lỗi từng trường, mất phản hồi và thử lại. Không coi kiểm kiểu là kiểm E2E.
