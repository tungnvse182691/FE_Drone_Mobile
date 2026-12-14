# Drone Operator · Đối chiếu 11 thao tác với hợp đồng B3/B4

Nguồn đối chiếu: [API-INDEX.md](../../roadguard/b3-b4-r3/MOBILE/API-INDEX.md), [openapi.yaml](../../roadguard/b3-b4-r3/MOBILE/openapi.yaml), [ui-flow.yaml](../../roadguard/b3-b4-r3/MOBILE/ui-flow.yaml) (`x-contract-revision = B3-B4-20261214-R3` · nhóm Drone `M15–M19`, `M25–M29`, `M32` không đổi so với `DRAFT1`) và [api.md](../../../.agents/skills/roadguard-mobile-ui/references/api.md).

Đặt `D = /api/v1/projects/{projectId}/drone-missions/{missionId}`.

| Mã | HTTP & Path | Màn hình trong preview | Hành vi đã mô phỏng & lưu ý khi tích hợp thật |
| --- | --- | --- | --- |
| `M15` | `GET /api/v1/me/drone-missions` | Trang chủ, Khảo sát | Đọc danh sách theo `missionId` ổn định (kể cả 2 chuyến trùng tên). Tách nhóm Đang mở / Đạt độ phủ / Khác và giữ bộ lọc khi Back. |
| `M16` | `GET D` | Chi tiết chuyến, Chi tiết chặng, Bản đồ | Đọc `route`, `legs[]` (`legId`, `fromM`, `toM`, `stripId`), `geometryVersion`, `uploadTargetId` và ETag có dấu ngoặc kép. Không chia đều chiều dài hay hardcode 4 chặng. |
| `M32` | `GET D/eligible-drones` | Sheet Chọn Drone | Chỉ tải danh sách Drone hợp lệ để Operator chọn trước khi gửi `M17 ACCEPT`. |
| `M17` | `POST D/response` | Chi tiết chuyến (Chờ nhận) | Bắt buộc online + `Idempotency-Key` + `If-Match` (ETag M16). `ACCEPT` cần `droneId`, `DECLINE` cần `droneId: null` và `reason`. Chuyến chuyển giao lại chỉ có `ACCEPT`. |
| `M25` | `POST /api/v1/uploads` | Chi tiết chặng, Đồng bộ | Mở phiên tải tệp video/telemetry theo `uploadTargetId` của M16. Không dùng luồng ảnh Reporter (`M20`) hay Crew (`M30/M31`). |
| `M26` | `POST /api/v1/uploads/{uploadId}/part-urls` | Chi tiết chặng | Cấp URL ký từng phần; khi tích hợp thật dùng client lưu trữ riêng không gửi Bearer. |
| `M27` | `POST /api/v1/uploads/{uploadId}/complete` | Chi tiết chặng | Kết thúc multipart với `If-Match` của phiên tải, trả `202`. |
| `M28` | `GET /api/v1/uploads/{uploadId}` | Chi tiết chặng, Đồng bộ | Tra cứu phục hồi phiên tải trước khi tạo lại. |
| `M29` | `GET /api/v1/files/{fileId}` | Chi tiết chặng | Đối chiếu tệp đạt `VERIFIED` trước khi nộp `M18`. |
| `M18` | `POST D/legs/{legId}/clips` | Chi tiết chặng | Gửi `videoFileId`, `telemetryFileId` (nullable khi GPS nhúng đạt), `replacesClipId` (khi thay) và `geometryVersion` với `Idempotency-Key` + `If-Match` (ETag M16). Trả `202` chỉ hiện **"Đang kiểm tra clip"**. |
| `M19` | `GET D/coverage` | Chi tiết chuyến, Chi tiết chặng | Đọc `legs[].state/reason`, `missingIntervals[].stripId/fromM/toM`, `complete`. Dùng để kết luận độ phủ, phục hồi sau `202`/`UNKNOWN_OUTCOME` và xử lý `stale_clip`. |

## Giới hạn bản mẫu
- Dữ liệu chuyến bay, tệp 4K RGB, tọa độ ĐH.05 và quá trình tải multipart là mô phỏng trong bộ nhớ trình duyệt; tải lại trang sẽ đặt lại dữ liệu mẫu (chỉ lưu sáng/tối và cỡ chữ trong `localStorage`).
- Không chứng minh HTTP thật, khả năng ký/upload native hay nghiệm thu Android.

## Đối chiếu kịch bản nghiệm thu BE (RC4.1 `05-ACCEPTANCE.json` & `01-BE-SPEC.md` B6)

| Ca BE | Yêu cầu từ báo cáo BE | Trạng thái trong preview `drone-390` |
| --- | --- | --- |
| `A12` | Tuyến 10 km chia 4 chặng không đều `[0,3000)`, `[3000,6000)`, `[6000,9000)`, `[9000,10000]`. Thiếu Chặng 3 (`Km7+200 – Km7+450`). Thay đúng clip Chặng 3 (`replacesClipId`), giữ nguyên 3 chặng còn lại, chặn `stale_clip` / GPS đứt / khác dải. | Đã đủ tại `DRN-021` · Chặng 3 → `Chọn clip thay thế` → `M18 (202)` → `M19`. |
| `A46` | Nhận chuyến bằng Drone hợp lệ (`M32` → `M17`), tải 1 clip (`M25–M29` → `M18`), đọc `M19`: `completeAfterOneClip = false`, `accessPointRequired = false`. | Đã đủ tại `DRN-025` / `DRN-019` (chưa kết luận hoàn tất theo số clip, không có điểm tiếp cận Drone). |
| `A49` | Từ chối chuyến (`M17 DECLINE`, `droneId: null`, bắt buộc lý do), `allowClipSubmission = false`. | Đã đủ tại `DRN-025` (nút Từ chối) & `DRN-011` (chuyến đã từ chối khóa nộp clip). |
| Hồ sơ | `GET /api/v1/profile`, `PATCH /api/v1/me`, `GET/PATCH /api/v1/me/phone-number` (tương đương Crew `1b35a5a`; ảnh đại diện chỉ ở bộ nhớ phiên mẫu). | Đã đủ trong tab `Hồ sơ` (khớp chuẩn `Ho-so.png`, gồm chỉnh sửa tên/SĐT khi online và trình căn chỉnh ảnh đại diện mẫu). |

## Ghi nhận BE_CONTRACT_GAP cho Bản đồ & GPS điểm phản ánh trên tuyến
- Màn **Bản đồ & GPS điểm báo** (`renderFullMap`) trong preview hiển thị các mốc GPS ẩn danh dọc theo tuyến được giao (lý trình Km, tọa độ WGS84, sai số GPS, loại hư hỏng, không PII người báo và không tạo điểm tiếp cận Drone) kèm nút mở Google Maps.
- Trong hợp đồng đích `B3-B4-20261214-R3` (`M16`), schema hiện chỉ trả `route.centerline`, `legs[]`, `missingIntervals[]`, **chưa có trường projection `reportedWaypoints[]`**. Khi tích hợp thật, cần BE bổ sung danh sách tọa độ ẩn danh đúng phạm vi tuyến trên `M16` (giữ nguyên quyền bảo mật Reporter).
