# Từ một thao tác trên Mobile tới API

Dùng cho [phiếu dựng màn](../assets/screen.md) khi cần dữ liệu. Ví dụ dưới dựa trên **hợp đồng đích** `RoadGuard-B3-B4-20261214/MOBILE` ngày 14/12/2026. B3 có mã cục bộ, B4 là thiết kế, M10 thuộc B5. Các ví dụ không chứng minh server đã mở endpoint. Phiên mới cần tìm gói được giao và mã BE tương ứng, đọc [quy tắc triển khai](../../../../skills/roadguard/SKILL.md) và ghi SHA, phần chưa commit. Nếu thiếu, đánh dấu khoảng trống, tiếp tục mẫu độc lập. Không lấy payload từ ảnh.

**Cách tra mã.** Trong gói này, `M14`, `M18` và các mã M khác chính là giá trị `operationId` trong OpenAPI. Ví dụ tìm `operationId: M18` để đọc yêu cầu nộp clip, sau đó tìm cùng giá trị trong `ui-flow.yaml`. Thao tác đồng bộ nguồn dùng tên đầy đủ `be_post_projects_projectId_offline_sync`.

## Quy trình nhỏ nhất cho một nút

1. Xác định vai trò, nhóm route, nơi mở và ID tài nguyên. Mở màn thật và caller. Đọc `MOBILE.md` → `API-INDEX.md` → `openapi.yaml` (method, path, headers, required, nullable, schema thành công và lỗi) → `ui-flow.yaml` (operationId, quyền và nhánh phục hồi) → `test-cases.json`. So với controller, DTO, guard và workflow ở BE đã pin. Nếu gói đổi, tra lại theo chức năng, không dựa riêng vào số M.
2. Viết một dòng cho mỗi nhãn và thao tác theo phiếu. Trường thiếu thì bỏ chỉ số hoặc hiện “Chưa có dữ liệu”. Tôn trọng số 0, enum lạ không tự cấp quyền. Không tính tỷ lệ từ một trang kết quả. Không dùng mã hiển thị, tên, GPS hay thứ tự hàng làm khóa.
3. Luồng đọc đi qua [apiClient](../../../../src/api/client.ts) → adapter theo vai trò → TanStack Query → dữ liệu trình bày → component. Base URL hiện đã chứa `/api/v1`. Dùng path tương đối bên dưới. Phân tách cache và nháp theo môi trường, người dùng, vai trò và tài nguyên. Giữ cursor/bộ lọc, bỏ kết quả về muộn sau khi đổi phiên. Giữ cơ chế đăng nhập, Zustand và SQLite hiện có.
4. Luồng ghi kiểm quyền, điều kiện, phiên bản và mạng → khóa nhấn lặp → ghi journal bền vững trước POST → gửi → đối chiếu kết quả → cập nhật đúng cache và nhãn. Theo [quy tắc gốc](../../../../AGENTS.md) và [idempotency](../../../../src/api/idempotency.ts). Giữ nguyên actor, mục tiêu, key, body, phiên bản khi phát lại cùng ý định. Không tạo khóa mới để vượt timeout. Chỉ dùng `If-Match` theo nguồn đúng tài nguyên, không đoán từ mã hiển thị hoặc tự chuyển số phiên bản thành ETag.
5. Kiểm đúng ID và phiên sau mỗi lần chờ, đọc lại nếu cần. Không log OTP, token, GPS cá nhân, URL ký, ảnh hoặc nội dung nhạy cảm. Tách mock khỏi transport thật. Không đổi hàng đợi của luồng cũ sang hợp đồng mới bằng cách đổi tên trường.

**Riêng upload.** Dùng client lưu trữ riêng cho PUT đến URL ký, không gửi Bearer hay cookie của ứng dụng. Lưu ETag từng phần trước khi hoàn tất. M22 và M27 cần If-Match của đúng phiên tải. URL hết hạn thì xin lại theo phiên, không tạo tài nguyên nghiệp vụ thứ hai.

## Crew · Nhận việc, chuẩn bị, nộp

[Tra đủ 17 thao tác](../../../../docs/design/crew-390/CREW-API.md) · [adapter hiện hành](../../../../src/api/crewApi.ts) · [mẫu Công việc](../../../../docs/design/crew-390/reference/Cong-viec.png)

- M01 → M02. Gắn `assignedAt` vào giờ giao, `endsAt` vào hạn, `actions` và `state` quyết định việc có thể làm. Mã hiển thị khác `taskId`. Cho xem chi tiết trước khi nhận.
- M03 `POST /projects/{projectId}/crew-tasks/{taskId}/accept` cần online, `assignmentId` và `deviceId`, Idempotency-Key và If-Match từ ETag M02 hiện hành. M04 từ chối chỉ khi được phép. Crew B nhận chuyển giao chỉ có Nhận. Không tạo lệnh nhận offline. M03 thành công nhưng M05 lỗi thì hiện “Đã nhận · Tải lại dữ liệu”, không gửi M03 lần nữa.
- M05 lấy gói, chính sách, ảnh tham chiếu và mốc thời gian đúng nhiệm vụ. M06 lấy tệp được phép. Chỉ báo sẵn sàng ngoại tuyến khi đủ dữ liệu bắt buộc. Ảnh PM dùng đối chiếu. Kết quả xác minh giữ liên kết điểm đã giao. Lỗi mới có ID riêng.
- Ảnh CrewTask mới dùng `be_post_projects_projectId_offline_sync` với nguồn ký v3 → kiểm durableAcknowledgment và COMMITTED/REPLAYED → M31 → M30 → M26 → PUT từng phần → M27 → M28/M29. Không dùng M25. M07 kiểm từng dòng, M08 đọc tiến độ, M09 kết thúc chuyến phù hợp kể cả khảo sát 0 lỗi. Chỉ nối M10 cho NORMAL khi B5 được xác minh.

## Reporter · Bổ sung vào đúng báo cáo

[adapter](../../../../src/api/reporterApi.ts) · [tiến độ](../../../../src/api/reporterProgress.ts) · mượn thứ tự khối từ [Đồng bộ](../../../../docs/design/crew-390/reference/Dong-bo.png), thay bằng lý do → ảnh cũ → ảnh bổ sung → nút gửi. Không hiển thị ETag cho người dùng.

| Người dùng thấy | Cách nối |
| --- | --- |
| Mã và ảnh của tôi | M12 `GET /reports/{reportId}` đọc `OwnReportDto` và ETag. M11 chỉ tạo phản ánh mới. |
| Lý do và tiến độ | M13 `GET /me/reports/{reportId}/progress`. Hiện `supplementRequest.message` nếu có, từng `items[].publicRef/status`, `completed/total` và `complete` theo server. Nếu yêu cầu đã hết, đóng quyền bổ sung, giữ nội dung nháp đúng phạm vi. |
| Ảnh đang tải, đang xác minh | M20 mở phiên Reporter → M21 lấy URL → PUT phần → M22 trả 202 → M23 tra phiên → M24 kiểm tệp. Chỉ dùng bằng chứng đã xác minh. |
| Gửi bổ sung | M14 `POST /reports/{reportId}/supplements` với ID cũ, Idempotency-Key và If-Match lấy từ M12. Theo `CreateReporterReportRequestDto` gồm `description` và `evidence`. Tra `ReportEvidenceInputDto` cho fileId, fileVersion, locationSource, capturedAt và location. Không đưa trường của UI hoặc requestId vào body ngoài schema. |
| Đã gửi, chờ đánh giá lại | M14 trả 200 thì nạp lại M12/M13. Giữ ảnh gốc và ảnh bổ sung. Nếu lỗi đọc lại, thử lại bước đọc, không tạo báo cáo mới. |

**Ví dụ kiểm thử.** Báo cáo có hai mục công khai, `completed=1`, `total=2`, `complete=false`. Hiện “1/2 đã hoàn tất” và trạng thái từng mục. Không báo hoàn tất cả báo cáo. Nếu 412 khi bổ sung, giữ nháp, nạp lại yêu cầu và ETag, chỉ gửi ý định mới sau khi người dùng kiểm tra.

### Ví dụ adapter thuần cho thẻ tiến độ Reporter

Đoạn TypeScript minh họa phần trình bày sau khi đã kiểm schema M13. Dùng type thật của dự án khi triển khai. Màn hiển thị lý do không đồng nghĩa có quyền gửi.

```ts
type Progress = {
  reportId: string
  completed: number
  total: number
  complete: boolean
  supplementRequest: { message: string } | null
}

function toReportCard(expectedId: string, data: Progress) {
  if (data.reportId !== expectedId) return { kind: 'mismatch' } as const
  const valid = data.total > 0 && data.completed >= 0 && data.completed <= data.total
  return {
    kind: 'ready',
    count: valid ? [data.completed, data.total].join('/') : null,
    complete: data.complete,
    reason: data.supplementRequest?.message.trim() || null,
  } as const
}
```

Kiểm bằng fixture trước khi nối UI. ID khác thì bỏ kết quả và tải lại đúng báo cáo. Tổng 0 thì ẩn tỷ lệ. `complete=false` thì dù đã tải hết ảnh cũng không báo hoàn tất. Khi `supplementRequest=null`, không hiện nút bổ sung. Nếu có yêu cầu, kiểm lại quyền và phiên bản khi bấm.

## Drone Operator · Thay clip của một chặng

[adapter](../../../../src/api/droneApi.ts) · [đọc lại video](../../../../src/api/operatorVideoReadback.ts) · mượn [Công việc](../../../../docs/design/crew-390/reference/Cong-viec.png) cho danh sách và [Xác minh](../../../../docs/design/crew-390/reference/Xac-minh.png) cho bản đồ. Đặt `D = /projects/{projectId}/drone-missions/{missionId}`.

1. M15 `GET /me/drone-missions` → M16 `GET D`. Hiện từng `legId` với `fromM/toM/stripId`, phạm vi tuyến và trạng thái. Dùng chặng thật, không chia đều chiều dài, không hardcode bốn clip. Dẫn tới tuyến được giao, không thêm điểm tiếp cận.
2. Khi nhận, M32 `GET D/eligible-drones` → chọn từ danh sách → M17 `POST D/response`. Body cần cả `decision, droneId, reason`. Nhận dùng ACCEPT và Drone hợp lệ. Từ chối dùng DECLINE, droneId null và lý do. M17 và M18 yêu cầu Idempotency-Key và If-Match lấy nguyên ETag có dấu ngoặc kép từ M16 mới nhất. M19 cung cấp clipId, không cung cấp ETag.
3. M19 `GET D/coverage` xác định clip hiện tại đúng `legId` và khoảng thiếu. Đọc lại phiên bản hiện hành, kiểm đích `uploadTargetId` của M16. Khi đích được BE hỗ trợ, tải qua M25 → M26 → PUT → M27 → M28/M29, kiểm đúng loại và tệp. Không dùng luồng ảnh Reporter hoặc Crew.
4. M18 `POST D/legs/{legId}/clips` gửi `videoFileId` và `geometryVersion`. `telemetryFileId` có thể null khi GPS nhúng đạt yêu cầu. Khi thay, gửi `replacesClipId` của chặng đó từ M19. Giữ clip cũ đến khi xác nhận. M18 trả 202 chỉ hiện “Đang kiểm tra clip”.
5. Đọc M19 sau 202 và khi mở lại. Giữ chặng đạt. Hiện `legs[].reason` cùng `missingIntervals[].stripId/fromM/toM`. Dùng `complete` để kết luận, kiểm bất nhất với khoảng thiếu. `stale_clip` thì tải lại chặng và yêu cầu chọn lại trước khi thay.

**Ví dụ kiểm thử.** Có bốn clip đã tải, M19 còn thiếu một khoảng ở chặng 3. Hiện “Cần bổ sung chặng 3”, chỉ thay clip của chặng 3. Kiểm network không gọi M18 cho ba chặng còn lại.

## Lỗi cần mô phỏng trước khi gắn

| Tình huống | Phản hồi và bước tiếp |
| --- | --- |
| Tải lần đầu / refresh / hết trang | Skeleton lần đầu, giữ dữ liệu cũ khi refresh, retry đúng trang lỗi và gộp theo ID. |
| Offline trước khi gửi | Lưu nháp nếu được phép. Việc bắt buộc online có lý do khóa. Không tự phát lại lệnh nhận. |
| Timeout sau POST / app bị đóng | `UNKNOWN_OUTCOME`. Hiện “Chưa xác nhận được kết quả”. Khôi phục journal, tra receipt hoặc tài nguyên. Chỉ replay nguyên yêu cầu theo hợp đồng khi an toàn. |
| 401 / 403 / 404 | Theo auth bridge, quyền hoặc tài nguyên đã thay đổi. Không đổi vai trò hay chuyển nháp sang tài khoản khác. |
| 409 / 412 / 428 | Đọc mã lỗi nghiệp vụ, nạp trạng thái và điều kiện còn thiếu. Giữ nháp, không tự ghi đè. |
| 400 / 422 / 429 / 5xx | Gắn lỗi đúng trường, giữ dữ liệu, tôn trọng thời gian thử lại và đối chiếu kết quả ghi chưa chắc chắn. |
| 202, 200 theo lô, tải 100% | Phân biệt tiếp nhận, từng dòng đã lưu, tệp được xác minh, hoàn tất và phê duyệt. Kiểm receipt hoặc readback tương ứng. |

**Auth và Hồ sơ.** Tra [authApi](../../../../src/api/authApi.ts), kiểm controller và DTO của từng trường. Gói M01–M32 không tự cấp sửa avatar, email, điện thoại hoặc đổi mật khẩu. Chỉ cho sửa khi có quyền và luồng tải hợp lệ. Ảnh preview vừa chọn vẫn là nháp cho tới khi hồ sơ đọc lại xác nhận.
