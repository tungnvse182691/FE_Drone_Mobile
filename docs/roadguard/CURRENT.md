# Chỉ mục nguồn BE · 14/12/2026

**Nền RC4.1** có `x-contract-revision = RC4.1-PROPOSED`. Đọc [GET-RC4.1](rc4.1/GET-RC4.1.md) trước [00-READ-ME](rc4.1/00-READ-ME.md). Tên họ RG-1214-RC4 và version 4.0.0-rc.4 vẫn xuất hiện trong bản này. [OpenAPI tham chiếu tại 355e70da](rc4.1/REFERENCE/openapi.be-355e70da.yaml) là ảnh chụp lịch sử của BE.

**Bổ sung B3/B4 (mới nhất · R3)** có `x-contract-revision = B3-B4-20261214-R3` (`4.1.0-b4-draft.3`, ngày 14/12/2026) đặt tại `b3-b4-r3/` (thay thế `b3-b4/` bản `DRAFT1` cho phần dựng màn hình và mock). B3 có mã cục bộ, B4 có mã BE cục bộ; vẫn chưa xác nhận server bật hoặc app đã tích hợp. Delta R3 so với DRAFT1 ở Mobile chỉ chạm **Reporter (`M11`, `M13`, `M14`)** — quy tắc 1 Report = 1 lỗi = 1 điểm GPS tại `evidence[0]` và mã lỗi `409 reference_scope_conflict`; nhóm **Crew** và **Drone (`M15–M19`, `M25–M29`, `M32`)** giữ nguyên. M10 cần xác minh B5. Không coi thời gian sửa file hay operationId trùng là bằng chứng đã triển khai. Nếu nhiệm vụ yêu cầu riêng RC4.1, chỉ dùng hàng RC4.1 của đúng client.

| Nhóm | Cách đọc |
| --- | --- |
| RC4.1 Mobile | [Bắt đầu](rc4.1/MOBILE/CODEX-START.md) · [OpenAPI](rc4.1/MOBILE/openapi.yaml) · [Luồng](rc4.1/MOBILE/ui-flow.yaml) · [Ca thử](rc4.1/MOBILE/test-cases.json) |
| B3/B4 R3 Mobile (mới nhất) | [MOBILE.md](b3-b4-r3/MOBILE/MOBILE.md) → [API index](b3-b4-r3/MOBILE/API-INDEX.md) → [OpenAPI](b3-b4-r3/MOBILE/openapi.yaml) → [Luồng](b3-b4-r3/MOBILE/ui-flow.yaml) → [Ca thử](b3-b4-r3/MOBILE/test-cases.json) · [Fixture capture v3](b3-b4-r3/MOBILE/crew-task-capture-v3.json) |
| B3/B4 DRAFT1 Mobile (lưu truy vết) | [MOBILE.md](b3-b4/MOBILE/MOBILE.md) → [API index](b3-b4/MOBILE/API-INDEX.md) → [OpenAPI](b3-b4/MOBILE/openapi.yaml) → [Luồng](b3-b4/MOBILE/ui-flow.yaml) → [Ca thử](b3-b4/MOBILE/test-cases.json) |
| RC4.1 Web | [Bắt đầu](rc4.1/WEB/CODEX-START.md) · [OpenAPI](rc4.1/WEB/openapi.yaml) · [Luồng](rc4.1/WEB/ui-flow.yaml) · [Ca thử](rc4.1/WEB/test-cases.json) |
| B3/B4 R3 Web (mới nhất) | [WEB.md](b3-b4-r3/WEB/WEB.md) → [API index](b3-b4-r3/WEB/API-INDEX.md) → [OpenAPI](b3-b4-r3/WEB/openapi.yaml) → [Luồng](b3-b4-r3/WEB/ui-flow.yaml) → [Ca thử](b3-b4-r3/WEB/test-cases.json) |
| B3/B4 DRAFT1 Web (lưu truy vết) | [WEB.md](b3-b4/WEB/WEB.md) → [API index](b3-b4/WEB/API-INDEX.md) → [OpenAPI](b3-b4/WEB/openapi.yaml) → [Luồng](b3-b4/WEB/ui-flow.yaml) → [Ca thử](b3-b4/WEB/test-cases.json) |
| BE và QA | [Đặc tả](rc4.1/01-BE-SPEC.md) · [B1](rc4.1/RC4-BE-B1.md) · [Đối chiếu](rc4.1/06-REVIEW.md) · [Acceptance](rc4.1/05-ACCEPTANCE.json) |
| Docs | [RC4.1](rc4.1/04-DOCS.md) → [Thay đổi B3/B4 R3](b3-b4-r3/DOCS.md) · [Rà soát HD14622](review/RoadGuard-HD14622-RC4.1-20261214.md) |

## Khi BE bổ sung phiên bản

1. Đặt nguyên thư mục mới bên cạnh `rc4.1/` và `b3-b4/`. Giữ nguyên cấu trúc nội bộ và tách Web với Mobile. Cập nhật chỉ mục này bằng đường dẫn tương đối, ngày, revision, SHA nếu có, client và phần được thay thế.
2. So từng operationId theo method, path, vai trò, trường bắt buộc, quyền, ETag, replay, lỗi, đọc lại và ca thử. Ghi màn bị ảnh hưởng. Dùng OpenAPI, ui-flow và test cùng bản. Không ghép hai file cùng tên bằng ghi đè.
3. Khi triển khai thật, kiểm source BE tại SHA được giao, xác nhận môi trường và phạm vi đã bật. Có xung đột thì ghi rõ hai nguồn, khóa riêng thao tác chưa rõ và tiếp tục phần độc lập. Không tự biến đề xuất hoặc kết quả mock thành xác nhận API thật.
