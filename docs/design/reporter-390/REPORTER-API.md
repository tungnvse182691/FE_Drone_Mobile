# Reporter · Đối chiếu thao tác với hợp đồng B3/B4 R3

Nguồn đối chiếu: [MOBILE.md](../../roadguard/b3-b4-r3/MOBILE/MOBILE.md), [API-INDEX.md](../../roadguard/b3-b4-r3/MOBILE/API-INDEX.md), [openapi.yaml](../../roadguard/b3-b4-r3/MOBILE/openapi.yaml) (`x-contract-revision = B3-B4-20261214-R3`) và [api.md](../../../.agents/skills/roadguard-mobile-ui/references/api.md).

| Mã | HTTP & Path | Màn hình trong preview | Hành vi đã mô phỏng & lưu ý khi tích hợp thật |
| --- | --- | --- | --- |
| `be_get_reports` | `GET /api/v1/me/reports` | Trang chủ, Phản ánh | Danh sách phản ánh của chính tài khoản, mở đúng bản ghi theo `reportId` ổn định (kể cả 2 dòng trùng tiêu đề `RPT-019` / `RPT-022`). |
| `M20`–`M24` | `/api/v1/reporter-evidence/uploads*` & `/files/{fileId}` | Gửi phản ánh, Bổ sung, Hàng đợi ảnh | Tải ảnh riêng cho Reporter (`M20` mở phiên → `M21` URL → PUT → `M22` trả `202` kèm `If-Match` → `M23` theo dõi → `M24` kiểm `VERIFIED`). Không dùng `M30/M31` của Crew hay `M25` của Drone. |
| `M11` | `POST /api/v1/reports` | Gửi phản ánh | Gửi `description` và `evidence[]` kèm `Idempotency-Key`. Ảnh đầu (`evidence[0]`) bắt buộc `locationSource = CAPTURE` và `accuracyMeters` `0–60 m`; ảnh phụ giữ nguyên nháp, **Thêm lỗi phản ánh** tạo nháp và khóa gửi mới. |
| `M12` | `GET /api/v1/reports/{reportId}` | Chi tiết phản ánh | Đọc `OwnReportDto` và ETag hiện hành (không hiển thị raw ETag). |
| `M13` | `GET /api/v1/me/reports/{reportId}/progress` | Chi tiết phản ánh | Hiển thị `supplementRequest.message`, từng `items[].publicRef/status`, tỷ lệ `completed/total` (chỉ khi `total > 0`) và `complete`. Không hiển thị người báo khác, ảnh Crew hay điểm chưa công bố. |
| `M14` | `POST /api/v1/reports/{reportId}/supplements` | Bổ sung phản ánh | Bổ sung vào **cùng `reportId`** kèm `Idempotency-Key` và `If-Match` từ `M12`. Giữ cả ảnh gốc lẫn ảnh bổ sung sau `200`; xử lý `412 concurrency_conflict` (giữ nháp, nạp lại ETag) và `409 reference_scope_conflict` (sau `W08` điều phối). |
| Hồ sơ | `GET /api/v1/profile`, `PATCH /api/v1/me`, `GET/PATCH /api/v1/me/phone-number` | Tài khoản | Khớp chuẩn `Ho-so.png`; ảnh đại diện chỉ lưu bộ nhớ phiên mẫu. |
