> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# RoadGuard Web · Khởi động RC4

**Mốc đối chiếu** · main `39f8ec87` và BE `355e70da` ngày 14/12/2026. Đặt bốn tệp của gói Web cạnh nhau tại `docs/roadguard/rc4/web/` trong repo hoặc cho Codex biết đường dẫn đã giải nén. Nếu nằm ngoài repo, yêu cầu Codex đưa ba tệp dữ liệu vào thư mục trên trước khi thêm liên kết. Đừng ghi đè một bản khác khi chưa xem diff.

## Lệnh gửi Codex của nhóm

> Đọc AGENTS.md gốc, quy tắc áp dụng cho thư mục và CODEX-START.md này. Xác nhận đang ở đúng repo Web. Kiểm tra git status, HEAD, các thay đổi chưa commit và đối chiếu ba tệp dữ liệu RC4 của Web. Đưa openapi.yaml, ui-flow.yaml và test-cases.json vào docs/roadguard/rc4/web/ nếu chưa có. Cập nhật AGENTS.md gốc bằng cách thêm khối bên dưới hoặc thay đúng khối cũ cùng dấu mốc. Đọc và bảo toàn mọi hướng dẫn khác, bản sửa của người dùng và cách phân quyền hiện tại. Nếu gặp hai khối, dấu mốc thiếu hoặc quy tắc xung đột, báo rõ điểm vướng trước khi thay phần đó. Không tạo AGENTS.md lồng. Chưa sửa source, chưa gọi API thật, cài gói, commit hoặc push. Kiểm lại đường dẫn, operationId, vai trò và diff. Báo các màn hình tái sử dụng được, thiếu API hoặc quyền gì, việc nào làm được bằng kiểm thử cô lập và thứ tự thực hiện theo tag. Chỉ báo đã cập nhật sau khi xác minh đúng một khối mới.

## Khối đề nghị bổ sung vào AGENTS.md

```markdown
<!-- ROADGUARD-RC4-WEB:BEGIN -->
## RoadGuard Web · RG-1214-RC4

- Đọc [Web OpenAPI](docs/roadguard/rc4/web/openapi.yaml), [luồng màn hình](docs/roadguard/rc4/web/ui-flow.yaml) và [ca kiểm](docs/roadguard/rc4/web/test-cases.json) theo chức năng được giao.
- Tra theo tag → operationId → vai trò → màn hình → điều kiện thao tác → test. Mỗi operationId có một client adapter. Dùng lại cấu trúc của repo. Các tên màn hình là gợi ý, không buộc tạo route mới.
- RC4 là đích thiết kế. Kiểm capability và hợp đồng BE được bàn giao trước khi bật tích hợp. Không suy quyền từ URL hoặc HTTP 200. Không dùng dữ liệu ví dụ làm fallback ứng dụng. Không tự thêm endpoint, đổi enum hay bỏ kiểm quyền.
- Với thao tác ghi, dùng đúng header được khai báo, ETag từ đúng tài nguyên và cùng khóa cho lần gửi lại cùng nội dung. Mất phản hồi phải đối soát. Không kết thúc việc do trễ hạn. Gói NORMAL giao trong hạn giữ khóa tới khi Supervisor xác nhận, kể cả làm lại sau hết bảo hành.
- Web dùng client cookie hiện có trong src/api/auth.ts. Bật credentials, lấy CSRF từ GET /api/v1/auth/web/csrf, dùng X-CSRF-TOKEN theo cơ chế repo. Không sao chép Bearer của Mobile.
- PM và Supervisor có vai trò riêng trên cùng màn hình. Supervisor chỉ xem Fast Track đã được PM chấp nhận. PM duyệt từng dòng NORMAL sau khi nộp đủ. Supervisor trả một dòng phương án thì trả cả bản, sau thi công chỉ xác nhận khi PM đã duyệt đủ.
- Giữ bố cục, phân quyền, điều hướng và quy tắc dữ liệu thật của Web. Kiểm nút duyệt nhiều dòng, không cho bỏ qua đánh giá từng lỗi.
- Khi bàn giao ghi SHA, tag, mã thao tác, màn hình, ca đã chạy và điểm chưa xác minh. Tách kết quả kiểm mẫu khỏi HTTP thật.
<!-- ROADGUARD-RC4-WEB:END -->
```

## Thứ tự dựng giao diện đề xuất

1. PM mở chính sách, kiểm sáu mã, lập nhiệm vụ, chuyển Crew và theo dõi khóa. Giữ returnTo khi chuyển sang tạo chính sách. A01–A03, A40–A42, A45.
2. Supervisor điều phối phản ánh, PM xử lý FIELD và AI, xem kho lỗi và bản đồ. A08, A11, A16, A33, A39, A43–A44.
3. PM duyệt kết quả từng dòng. Supervisor xem Fast Track ngay cả khi không có NORMAL. Trình kế hoạch, trả cả bản, giao và nghiệm thu. A04–A06, A15, A18, A29, A34, A36–A37, A47.
4. Lập chuyến Drone và kiểm khoảng thiếu. Thay chặng hỏng, kiểm lại ảnh hưởng tới AI. A12 và A46.

## Cách đọc một chức năng

Chọn dòng bên dưới. Mở `ui-flow.yaml → screens` theo id. Đối chiếu `existingFilesToInspect` với nhánh đang làm. Dùng `onEnter` sau khi đã có ID và quyền. Tạo điều khiển theo `actions[].event`, `roles` và `guard`. Chuyển đến `to` sau thành công. Với `kind=local`, chỉ đổi trạng thái giao diện. Các chuỗi workflows mô tả hành trình có thể đi qua nhiều vai trò.

Tra `operationId` trong OpenAPI. Đọc parameters, security, requestBody nếu có, responses, headers và mã lỗi. Đường dẫn đã chứa /api/v1. Dùng schema cho kiểu dữ liệu, examples cho test cô lập. Không dùng example.invalid làm host thật. Dữ liệu test giữa các ca độc lập. Khi ghép bước phải truyền ID, ETag và quyền từ phản hồi trước. Trong test-cases.json, số thứ tự bỏ qua là bước của vai trò ở nền tảng khác.

| Cụm chức năng | Mã thao tác | Màn hình |
|---|---|---|
| Chính sách Fast Track | W01, W02, W03, W04, W05, W06 | policy, dispatch, planDetail, review |
| Điều phối Reporter | W07, W08, W09, W36, W41 | routing |
| Xác minh phản ánh | W10, W11, W37 | verify |
| Kiểm tra AI | W12, W13 | inboxAI |
| Kho lỗi và bản đồ | W14, W15, W16, W35, W39 | map, inboxAI, review, planDetail, acceptance, dispatch, flights |
| Phân công Crew | W17, W19, W18, W20, W21, W40, W42 | dispatch, jobs, planDetail, flights |
| Hậu kiểm hiện trường | W22, W23 | review |
| Phương án NORMAL | W24, W25, W26, W27, W28 | plans, planDetail |
| Nghiệm thu NORMAL | W29, W30, W31 | acceptance |
| Điều hành Drone | W32, W38, W33, W34 | flights, coverage |

## Kiểm tra sau khi lập trình

Chạy `tsc -b` bằng TypeScript của repo, `node --test tests/*.test.mjs`, `npm run build` với VITE_ENABLE_SYSTEM_LAB không được đặt. Kiểm trực tiếp hai vai trò và trạng thái làm mới trang. Luôn thử dữ liệu trống, đang tải, mất quyền, xung đột, lỗi từng trường, mất phản hồi và thử lại. Không coi kiểm kiểu là kiểm E2E.
