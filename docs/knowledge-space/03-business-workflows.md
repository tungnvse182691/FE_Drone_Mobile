# 03. Luồng nghiệp vụ Mobile (Reporter · Operator · Crew)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED` (một số luồng Crew/Operator đã `RUNTIME_VERIFIED` — xem chi tiết ở [09-current-status.md](09-current-status.md))

---

## 1. Luồng Reporter (`REPORTER`)

Phạm vi: Người dân hoặc đại diện chủ đầu tư gửi phản ánh hư hỏng mặt đường và theo dõi tiến độ xử lý của **chính mình**. Không có tính năng tra cứu công khai không đăng nhập.

```mermaid
flowchart TD
  A["Đăng ký email + mật khẩu + loại Reporter (API-010)"] --> B["Xác thực OTP (API-012 / gửi lại API-011)"]
  B --> C["Đăng nhập Android (API-002)"]
  C --> D["Chụp ảnh bằng camera; GPS tùy khả dụng ở ảnh chính"]
  D --> E["Upload private photo (API-211 → API-214 → PUT → API-213)"]
  E --> F["Chờ BE xác minh file VERIFIED (API-212 / API-208)"]
  F --> G["Gửi phản ánh (API-216)"]
  G --> H["Theo dõi danh sách & chi tiết (API-215 / API-217 / API-218)"]
  H --> I["Bổ sung hồ sơ khi cần (API-219 + If-Match)"]
```

- **Quy tắc quan trọng:**
  - Gửi mới và bổ sung đều dùng camera, tối đa hai ảnh mỗi lượt. Chỉ ảnh chính lấy GPS khi chụp và GPS là tùy chọn. Ảnh phụ giữ `photoLocation = null`, `locationSource = UNKNOWN`. Khi xóa ảnh chính, chụp lại ảnh chính và giữ vai trò của ảnh phụ.
  - Hoàn tất upload (`complete`) **không** đồng nghĩa ảnh đã `VERIFIED`; chỉ được đính kèm `fileId` + `fileVersion` đã `VERIFIED` thuộc đúng chủ sở hữu.
  - Reporter không thấy `projectId`/`defectId` nội bộ và không gọi các route Case/Candidate/Defect/Survey/FIELD.
  - Nếu phản ánh bị thay đổi phiên bản khi bổ sung (`412 Precondition Failed`), app tải lại chi tiết mới nhất và báo xung đột.
  - Quên mật khẩu Reporter dùng luồng reset OTP riêng (`/auth/reporter/password-reset/request` & `confirm`, [src/api/reporterPasswordReset.ts](../../src/api/reporterPasswordReset.ts)).

---

## 2. Luồng Drone Operator (`DRONE_OPERATOR`)

Phạm vi: Tiếp nhận nhiệm vụ khảo sát do PM tạo/giao trên Web, thực hiện bay khảo sát theo gói công việc đã ghim tuyến, tải video 4K RGB và nộp dataset.

```mermaid
flowchart TD
  A["Xem danh sách nhiệm vụ khảo sát (API-038)"] --> B["Xem chi tiết & gói công việc / bản đồ tuyến (API-226, API-225, API-104)"]
  B --> C{"Chấp nhận hay từ chối?"}
  C -- "Chấp nhận" --> D["Chấp nhận (API-227 + Idempotency-Key + If-Match)"]
  C -- "Từ chối" --> E["Từ chối kèm lý do (API-230 + Idempotency-Key + If-Match)"]
  D --> F["Chọn video và thời gian ghi hình"]
  F --> G["Upload multipart (API-233 → API-236 → PUT → API-235) & chờ VERIFIED (API-234 / API-029)"]
  G --> H["Nộp Dataset gắn thiết bị & tuyến (API-229 + If-Match)"]
  H --> I["Đọc lại Dataset & độ phủ tuyến (API-026, API-025)"]
```

- **Dataset mới:** `videoFileIds` chứa video mới, `telemetryFileIds = []` và `pairs` gắn `telemetryFileId = null`, `timeOffsetMilliseconds = 0`. UI chọn tệp video và thời gian ghi hình. SRT/telemetry cũ vẫn có thể đọc lại và BE vẫn hỗ trợ contract. [Worklog video-only](../worklogs/OPERATOR-LOCAL-UI-VIDEO-ONLY-20261130.md)
- **Quy tắc quan trọng:**
  - Operator chỉ thấy và thao tác trên nhiệm vụ được giao trong phạm vi dự án hiện hành; không sửa hình học tuyến, không chạy AI và không tự chuyển giao nhiệm vụ (API-231 do PM thực hiện).
  - Thiếu tệp telemetry không tự đồng nghĩa đạt độ phủ (`coverage PASS`).
  - Hỗ trợ luồng bổ sung khảo sát (PM tạo yêu cầu bổ sung qua API-232, Operator nhận nhiệm vụ bổ sung và nộp lại).
  - Ghi nhận giới hạn: Tích hợp DJI SDK trực tiếp và tự động hút file từ tay cầm bay là `NOT_VERIFIED` / `OUT_OF_SCOPE`; app nhận file người dùng chọn từ thiết bị và bảo toàn metadata/provenance.

---

## 3. Luồng Repair Crew (`REPAIR_CREW`)

Crew là vai trò có nghiệp vụ sâu nhất trên Mobile, gồm **3 nhánh chính**: đo đạc hiện trường (`FIELD`), thi công theo kế hoạch (`NORMAL`), và sửa chữa nhanh (`Fast Track`), kèm cơ chế làm việc offline có chữ ký.

### 3.1. Nhiệm vụ FIELD (Đo đạc & Ghi nhận hiện trường)
1. **Nhận việc:** Đọc danh sách nhiệm vụ được giao (`API-078` hoặc `/me/inspection-tasks`), xem chi tiết/bản đồ/lịch sử (`API-080`, `API-087`, `API-088`, `API-094`). Chấp nhận (`API-081`) hoặc từ chối (`API-091`) kèm `If-Match` và `Idempotency-Key`.
2. **Bắt đầu & Đo đạc:** Ghi nhận mốc bắt đầu (`API-093`, bất biến sau lần đầu), nhập kích thước thực tế (dài, rộng, sâu theo cm/m/m² — **tuyệt đối không nhập chi phí/định mức vật tư** theo UD-06), đối chiếu lý trình và chụp ảnh `MEASUREMENT` / `BEFORE` (gắn tọa độ WGS84 tùy chọn theo từng ảnh).
3. **Upload & Nộp hồ sơ FIELD:** Upload ảnh qua phiên multipart (`API-233` → `API-236` → PUT → `API-235`), xác nhận `VERIFIED` (`API-234` / `API-029`), sau đó nộp `FIELD submission` (`API-095`).
4. **Xem xét & Bổ sung:** Nếu PM yêu cầu bổ sung (PM dùng `API-092` trên Web), Crew đọc lại submission (`API-096`) và gửi bổ sung (`API-095`) giữ nguyên `ParentSubmissionId` và `start-origin` gốc.

### 3.2. Phân biệt FIELD, NORMAL và Fast Track

| Tiêu chí | `FIELD` ở chế độ `MEASURE_ONLY` | `NORMAL` (Sửa chữa theo kế hoạch) | `Fast Track` (Sửa chữa nhanh) |
| :--- | :--- | :--- | :--- |
| **Mục đích** | Chỉ đo đạc hiện trường, chụp `MEASUREMENT`/`BEFORE` để PM thẩm định | Thi công sửa chữa theo gói/hạng mục đã được PM phê duyệt phương án | Đo và sửa ngay tại hiện trường khi đủ điều kiện chính sách |
| **Quyền sửa chữa** | **Cấm sửa** | Được phép khi có RepairItem/binding hợp lệ từ BE | Chỉ được phép khi BE xác nhận đủ điều kiện qua `API-146` + policy revision + bootstrap thật (FE không hardcode ngưỡng) |
| **Luồng đánh giá hồ sơ** | PM đánh giá hồ sơ đo trên Web (`API-092`) | Crew nộp `AFTER` → PM đánh giá (`Reviewed`) → **Supervisor nghiệm thu cuối (`Confirmed`)** | Crew nộp `AFTER` → gửi **PM trực tiếp đánh giá và xử lý đóng lỗi** theo workflow Fast Track |
| **Tái sử dụng ảnh `BEFORE`** | Chụp mới nếu chưa có | Có thể tái dùng `BEFORE` của Reporter/Drone khi khớp vị trí/hiện trạng và giữ nguyên nguồn | Tương tự, bảo toàn source lineage |

### 3.3. Chu trình thi công sửa chữa (`NORMAL` / `Fast Track`) & Correction
1. **Kiểm tra điều kiện & Biện pháp an toàn:** Đối với Fast Track, đọc `API-146` để kiểm eligibility và policy hiện hành. NORMAL dùng ngữ cảnh sửa chữa đã được phê duyệt và liên kết phân công. Khi có biện pháp an toàn được giao, đọc `API-152` và ghi nhận thực hiện (`API-153`/`154`/`155`).
2. **Đánh giá trước thi công (Assessment):** Gửi `API-156` (kèm số đo, vị trí/checklist, ảnh `BEFORE` đã `VERIFIED`).
3. **Bắt đầu & Kết thúc thi công:** Gọi `API-161` (Execution Start) → thực hiện sửa chữa → gọi `API-160` (Execution Finish). Sau khi có biên nhận kết thúc hợp lệ, chụp và upload ảnh `AFTER` gắn đúng hồ sơ.
4. **Nộp hồ sơ hoàn tất & Yêu cầu đánh giá:** Gửi `API-157` để nộp hồ sơ sau sửa. `API-150` là thao tác yêu cầu đánh giá riêng của hạng mục và chỉ dùng khi workflow yêu cầu.
5. **Chỉnh sửa sau phản hồi (Correction):** Khi PM yêu cầu chỉnh sửa, Crew mở màn `repair-correction` gửi `API-159` kèm `If-Match` và lineage hiện hành.
6. **Xác nhận bàn giao/nhận việc (Receiving ACK):** Crew đọc danh sách/chi tiết yêu cầu bàn giao (`API-135`, `API-136`) và xác nhận (`API-137`); quyền hẹn lịch (`API-138`) bị chặn với Crew ở BE (luồng hẹn lịch thuộc Supervisor theo guard; nhánh bổ sung do PM xử lý qua giao lại nhiệm vụ).

---

## 4. Điểm giao với PM Review và Supervisor Nghiệm thu

- Crew đọc trạng thái từ API tương ứng với hồ sơ. Với FIELD, `API-096` đọc lại hồ sơ đã nộp và phản hồi của PM. Quyền đánh giá nằm ở Web.
- Ca NORMAL đã nghiệm thu hiển thị `Đã gửi hồ sơ` → `Hồ sơ đã được chấp nhận` sau PM `ACCEPT` → `Đã nghiệm thu` sau Supervisor `Confirmed`. Fast Track chuyển hồ sơ đến PM trực tiếp để đánh giá và xử lý đóng lỗi theo chính sách.
- Khi hồ sơ đã ở trạng thái `Đã nghiệm thu`, màn hình closeout trên Mobile khóa hoàn toàn hành động `START`/`FINISH` và không cho gửi lại lệnh cũ (`RUNTIME_VERIFIED` trong [NORMAL-OFFLINE-TIME-ANCHOR-20261130.md](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md)).
