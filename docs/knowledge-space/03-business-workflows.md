# 03. Luồng nghiệp vụ Mobile (Reporter · Operator · Crew)

> Cập nhật: `2026-12-14` · Source theo [baseline](00-README.md#1-baseline-và-authority). Evidence và giới hạn từng luồng tập trung tại [08](08-testing-and-acceptance.md).

---

## 1. Luồng Reporter (`REPORTER`)

Phạm vi: Người dân hoặc đại diện chủ đầu tư gửi phản ánh hư hỏng mặt đường và theo dõi tiến độ xử lý của **chính mình**. Không có tính năng tra cứu công khai không đăng nhập.

```mermaid
flowchart TD
  A["Đăng ký email + mật khẩu + loại Reporter (API-010)"] --> B["Xác thực OTP (API-012 / gửi lại API-011)"]
  B --> C["Phiên Reporter do BE trả sau verify; đăng nhập API-002 khi cần"]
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

### 1.1. OTP, thoát màn và phục hồi đăng ký

API-010/011 trả `expiresAt` authoritative và `resendAfterSeconds`; FE hiển thị **hai mốc độc lập**: thời hạn mã và cooldown gửi lại. [reporterOtp](../../src/api/reporterOtp.ts) xử lý deadline UTC, ước lượng clock skew theo HTTP Date/độ trễ khi có; background/foreground tính lại thời gian, không đặt OTP lifetime cố định. API trả thành công mới mở/tiếp tục intent; màn nhập mã không chứng minh thư Gmail đã được nhận.

Back/reopen trong cùng tiến trình giữ registration context và intent hợp lệ thay vì tự đăng ký lại hoặc tạo key mới. Khi server từ chối intent hoặc mã hết hạn thực tế, UI nêu lỗi/recovery tương ứng; hết cooldown chỉ cho phép gửi lại, không đồng nghĩa mã hết hạn. Register/resend/verify giữ body/key đúng operation khi retry; không tự retry auth vô hạn.

Intent Pending đã hết hạn đi luồng **đăng ký lại bằng thông tin và mật khẩu ban đầu**; BE quyết định liên kết tài khoản và cấp intent mới. FE không sửa dữ liệu/đồng hồ để ép hợp lệ. Sau verify thành công dùng token/user BE trả và guard chuyển vào Reporter. Registration recovery context/key/body hiện giữ trong RAM: process death chưa có exact replay phục hồi hoàn chỉnh và không có contract GET intent cho FE tự đọc lại. Không persist password/OTP để lấp khoảng trống này.

Các lỗi thực thi đã đối chiếu: `400/registration_otp_invalid`, `410/registration_otp_expired`, `409/registration_intent_consumed`, `429/registration_otp_attempts_exceeded`; not-found/conflict/rate-limit/delivery failure giữ status/code và phản hồi an toàn. Chi tiết HTTP/Android cùng giới hạn tại [worklog OTP](../worklogs/REPORTER-OTP-CONTRACT-SYNC-20261202.md).

### 1.2. Quên mật khẩu và phân vai

UI cho chọn **Nhân viên / Người phản ánh**. Crew/Operator là tài khoản nội bộ do quản trị quản lý, được hướng dẫn liên hệ quản trị viên; không gửi yêu cầu Reporter reset cho email nội bộ. API-008 là capability hỗ trợ khôi phục nội bộ của BE, không phải lý do mở luồng reset OTP Reporter cho Crew. Reporter dùng request/confirm riêng, phản hồi opaque để không lộ tài khoản tồn tại. Giữ must-change-password guard và role adapter. [Worklog auth/recovery](../worklogs/AUTH-RECOVERY-AND-ROLE-ALIGNMENT-20261203.md)

Local Mailpit đã kiểm OTP; Gmail/SMTP/provider Ubuntu của ca nhóm phản ánh còn `NOT_VERIFIED`. Không hardcode thời hạn, giả gửi mail thành công hoặc tự chuyển endpoint để che khác biệt deploy.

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
  - Offline Operator chỉ đọc nhiệm vụ đã tải, chọn/lưu video và thời gian trong nháp. Có mạng phải xác thực và kiểm assignment/drone/version lại trước manual resume → VERIFIED → dataset → readback; không có offline accept/start bằng authority Crew. [Cơ chế riêng](05-offline-and-sync.md#6-operator-offline-cachedraftmanual-resume)

---

## 3. Luồng Repair Crew (`REPAIR_CREW`)

Crew là vai trò có nghiệp vụ sâu nhất trên Mobile, gồm **3 nhánh chính**: đo đạc hiện trường (`FIELD`), thi công theo kế hoạch (`NORMAL`), và sửa chữa nhanh (`Fast Track`), kèm cơ chế làm việc offline có chữ ký.

### 3.1. Nhiệm vụ FIELD (Đo đạc & Ghi nhận hiện trường)
1. **Nhận việc:** Đọc danh sách nhiệm vụ được giao (`API-078` hoặc `/me/inspection-tasks`), xem chi tiết/bản đồ/lịch sử (`API-080`, `API-087`, `API-088`, `API-094`). Chấp nhận (`API-081`) hoặc từ chối (`API-091`) kèm `If-Match` và `Idempotency-Key`.
2. **Bắt đầu & Đo đạc:** Ghi nhận mốc bắt đầu (`API-093`, bất biến sau lần đầu; offline dùng start-origin đã persist), nhập kích thước thực tế theo trường/đơn vị contract — **tuyệt đối không nhập chi phí/định mức vật tư** theo UD-06 — đối chiếu lý trình và chụp ảnh `MEASUREMENT` / `BEFORE` (tọa độ tùy chọn theo từng ảnh). Lưu nháp không tự tạo một mốc bắt đầu khác khi mở lại.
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

### 3.4. Đơn vị FastTrack và vị trí quan sát

Tại `ff7458f`, [guide số đo](../../src/components/crew/CrewFastTrackMeasurementGuide.tsx), [nháp FIELD](../../src/api/crewFieldDraft.ts) và [presentation](../../src/utils/crew-field-presentation.ts) giữ nguyên **code/minimum/maximum/unit API-146**. PM hiện cấu hình Area và DepressionDepth: diện tích m²; độ sâu mm/cm/m theo policy. Hồ sơ và màn Chỉnh số đo hiển thị ngưỡng gốc, ví dụ **0–3 m**, không tự đổi sang 0–300 cm để khớp mặc định FE.

Số đo mới, kể cả số đo chính khởi tạo từ API-080, ưu tiên đơn vị policy. Chỉ đề xuất tiêu chí PM thực sự cấu hình. Số đo nháp đã nhập không bị đổi đơn vị/diễn giải lại âm thầm; khác đơn vị được cảnh báo và hướng dẫn kiểm tra/chỉnh tường minh. Eligibility vẫn do BE; không suy đủ điều kiện sửa chỉ từ khoảng số đo. NORMAL, MEASURE_ONLY, nhiệm vụ lịch sử và `requiredMeasurementType` giữ semantics riêng.

Lựa chọn vị trí lấy từ geometry/task và [crew-position-proof](../../src/utils/crew-position-proof.ts): lý trình/đoạn/tấm hoặc checklist theo nguồn có thật. `022c3d4` đã bỏ **“Chưa xác định”** khỏi danh sách lựa chọn và không tự chọn thay người dùng. `UNKNOWN`/null lịch sử vẫn là thiếu location proof; không xóa hồ sơ cũ hoặc suy rằng contract luôn cấm nộp hồ sơ thiếu vị trí.

---

## 4. Điểm giao với PM Review và Supervisor Nghiệm thu

- Crew đọc trạng thái từ API tương ứng với hồ sơ. Với FIELD, `API-096` đọc lại hồ sơ đã nộp và phản hồi của PM. Quyền đánh giá nằm ở Web.
- Ca NORMAL đã nghiệm thu hiển thị `Đã gửi hồ sơ` → `Hồ sơ đã được chấp nhận` sau PM `ACCEPT` → `Đã nghiệm thu` sau Supervisor `Confirmed`. Fast Track chuyển hồ sơ đến PM trực tiếp để đánh giá và xử lý đóng lỗi theo chính sách.
- Khi hồ sơ đã ở trạng thái `Đã nghiệm thu`, màn closeout khóa `START`/`FINISH` và không cho gửi lại lệnh cũ (ca Android NORMAL trong [worklog](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md)).
- Phân biệt **nháp local → đã gửi → file VERIFIED → durable ACK/readback → readiness hồ sơ → PM đánh giá → nghiệm thu theo nhánh**. Ca MeasureOnly tại `d8bfaf5` có đủ ba origin COMMITTED/durable ACK nhưng readiness INCOMPLETE/LOCATION_UNKNOWN: đồng bộ thành công không phải PM đã chấp nhận. [Chi tiết offline](05-offline-and-sync.md)

## Cập nhật luồng nghiệp vụ 14/12/2026

### Reporter
API-210 và API-218 vẫn là nội dung ảnh authenticated theo quyền publication/private evidence. Binary được ghi vào cache riêng tư trước khi render. Giữ session guard, abort khi blur/đổi actor, MIME/size limit và xóa file ghi dở. Camera, Photo Viewer và BottomNav chỉ thay presentation trong phạm vi đã duyệt, không thay quyền hoặc API. Thumbnail Reporter chưa có capability BE được xác nhận, không tự dùng thumbnail AI.

### Operator
Upload video giữ source recheck/SHA-256, signed URL/headers, byte-range, journal durable, ETag theo part, retry giới hạn/backoff, URL renewal, pause/resume, Complete sau đủ part và VERIFIED sau verifier. Concurrency 1/2/3 là các mode runtime có điều kiện. Feature flag thử nghiệm chỉ có hiệu lực ở Dev Client, release/Android 9 vẫn mode 1 theo evidence hiện hành. Auto-resume sau pause còn `NOT_VERIFIED` về root cause. Benchmark BE/local không phải Android/Internet acceptance.

### Crew
NORMAL và Signed Offline dùng server authority. Fast Track P1 cần bootstrap/policy/package/item/binding/itemVersion thật. Late Claim, recovery và handover giữ identity cũ, session/actor/assignment guard và receipt/readback. Tối ưu mở nhiệm vụ chỉ thay cách đọc và lifecycle, không cấp quyền mutation mới. Camera/GPS/validation và BEFORE lineage vẫn là precondition độc lập.

### Auth
OTP expiry và resend cooldown là hai mốc khác nhau. Rate limit, consumed/expired/invalid status, session guard và recovery giữ nguyên contract. Registration context hiện còn giới hạn exact replay sau process death vì context nhạy cảm giữ trong RAM.
