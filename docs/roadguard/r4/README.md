# RoadGuard · Bàn giao Web và Mobile

**14/12/2026 · R4 FE handoff · B0–B5 và mock B6**  
Đây là bản có thể gửi cho hai team để dựng giao diện, adapter và fixture song song. Baseline là R3, cập nhật với mã nguồn công việc trên nhánh `anh`, HEAD `add85b31`, có thay đổi B0–B6 đang làm trong worktree. Hợp đồng trong gói cần được xác nhận trên môi trường tích hợp trước khi bật route mới.

| Team | Tài liệu bắt đầu | Hợp đồng và luồng | Danh sách ca |
| --- | --- | --- | --- |
| Web PM, Supervisor | [CODEX-START.md](WEB/CODEX-START.md) · [Hướng dẫn triển khai](WEB/WEB.md) · [Chỉ mục API](WEB/API-INDEX.md) | [OpenAPI](WEB/openapi.yaml) · [UI flow](WEB/ui-flow.yaml) | [test-cases.json](WEB/test-cases.json) |
| Mobile Crew, Reporter, Operator | [CODEX-START.md](MOBILE/CODEX-START.md) · [Hướng dẫn triển khai](MOBILE/MOBILE.md) · [Chỉ mục API](MOBILE/API-INDEX.md) | [OpenAPI](MOBILE/openapi.yaml) · [UI flow](MOBILE/ui-flow.yaml) | [test-cases.json](MOBILE/test-cases.json) |
| Hai team | [Quy tắc nghiệp vụ chung và ca xuyên suốt](SHARED-RULES.md) | Giữ nguyên `operationId`, ID tài nguyên, enum và mã lỗi máy | Dùng ID bắt đầu bằng `H-` cho các ca mới |

Ca B6 tuyến 9 km áp dụng cho cả hai client. Đọc [ca chung và cách vẽ hai mép](SHARED-RULES.md#5-b6--giao-bay-tuyến-dài-và-hiển-thị-hai-mép-đường) và dùng các fixture `H-W07`–`H-W09`, `H-M05`.

## Trạng thái tích hợp

| Trạng thái trong YAML | Khi sử dụng |
| --- | --- |
| `R3_BASELINE` | Dùng để dựng mock và adapter. Đối chiếu payload, mã lỗi và quyền với môi trường BE của team trước khi bật. Một số fixture R3 mô tả từng lệnh độc lập. |
| `BE_LOCAL_B5` | Đã đối chiếu mã nguồn B5 hoặc route Case cục bộ. Hồi quy B5 trước đó qua 36/36 trên SQL Testcontainers ở build cô lập. W45 và W46 là ID được gán trong gói này cho route Case đã có. Bật sau khi xác nhận môi trường dùng đúng build, schema và dữ liệu. |
| `MOCK_ONLY_B6` | Dựng màn Drone bằng fixture. Chờ xác nhận lịch dải, kết quả độ phủ, luồng xác nhận dải và các ca B6 trên build tích hợp. |

Nguồn đối chiếu trong repo BE gồm `planning/development/RC4-BE-B1.md`, `RC4-BE-B5.md`, `RC4-BE-B6.md`, các hướng dẫn theo client trong `docs/superpowers/plans/2026-12-14-rc4-b{4,5,6}/` và controller/repository tương ứng trên nhánh `anh`. Kết quả SQL ở `docs/superpowers/plans/2026-12-14-rc4-b5.md` mục hậu kiểm.

## Cách bàn giao

Bản R4 đang ở trạng thái **chờ gửi team**. Hai team cần giữ cấu trúc thư mục để các liên kết tới quy tắc chung vẫn hoạt động.

Gửi thư mục `WEB` cho Web, `MOBILE` cho Mobile và gửi `SHARED-RULES.md` cho cả hai. File `CODEX-START.md` có yêu cầu Agent từng team bổ sung vào `AGENTS.md` hiện có trong repo của họ. Hai team có thể thống nhất fixture và bắt đầu song song theo `operationId`. Khi dùng môi trường tích hợp, ưu tiên chạy ca xuyên suốt từ Case đến công bố Reporter và ca NORMAL có một dòng sửa lại, một dòng xác minh.

Kết quả xác minh của gói nằm trong [VERIFICATION.md](VERIFICATION.md).

