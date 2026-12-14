# RoadGuard Mobile R4 · Spec Nối API Thật, Kịch Bản Test E2E (3 Vai Trò) & 3 Prompt Chạy Song Song

**Ngày:** 14/12/2026  
**Nhánh làm việc:** `anh-new`  
**Stack BE/AI Docker đang chạy:** `roadguard-b6-local` (BE nhánh `anh`, HEAD `add85b313d848290a9b0d303c2be9b5a896c06c4`, đã xác minh HTTP 200 tại `http://192.168.1.17:18106/health` và `359` path trên Swagger `/swagger/v1/swagger.json` — toàn bộ API R4 B0–B6 Mobile & Web đều đã sống).

---

## 1. Môi trường tích hợp & Bộ dữ liệu kiểm thử

| Hạng mục | Giá trị đã xác minh |
| --- | --- |
| API origin (Mobile & Playwright) | `http://192.168.1.17:18106` |
| API prefix | `/api/v1` (full: `http://192.168.1.17:18106/api/v1`) |
| Health & Swagger | `http://192.168.1.17:18106/health` · `http://192.168.1.17:18106/swagger/v1/swagger.json` |
| MinIO presigned upload | `http://192.168.1.17:19106` (PUT từng part đúng URL ký từ API, **tuyệt đối không gửi Cookie/Bearer tới MinIO**) |
| Cấu hình cục bộ Mobile (không commit) | Tạo `.env.local` ở gốc repo: `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.17:18106/api/v1` (hỗ trợ sẵn trong `src/api/client.ts`) |
| Hợp đồng nguồn R4 | `docs/roadguard/r4/MOBILE/` (`MOBILE.md`, `API-INDEX.md`, `openapi.yaml`, `ui-flow.yaml`, `test-cases.json`, `crew-task-capture-v3.json`) + `docs/roadguard/r4/SHARED-RULES.md` |
| Bộ dữ liệu test trên đĩa (giữ nguyên, không di chuyển/xóa) | `D:\RoadGuard-Bo-Test\` (`Bản chính\`, `FE-Test-Images\`, `B6-local-results\`, `01-GeoJSON-tim-duong\`, `HUONG-DAN-FE-TEST-ANH.md`) |

### Lấy mật khẩu tài khoản thử nghiệm tại runtime (KHÔNG hard-code / KHÔNG log mật khẩu)

```powershell
docker exec roadguard-b6-local-api-1 cat /handoff/demo-accounts.json | ConvertFrom-Json
```

### Phân tách tài khoản, dự án & cổng Expo Web giữa 3 Box Chat (chống đụng dữ liệu khi chạy song song)

| Box | Vai trò Mobile | Tài khoản Mobile | Tài khoản Web Driver | Dự án / Dữ liệu test | Cổng Expo Web |
| --- | --- | --- | --- | --- | ---: |
| **Box 1** | **Crew** (`REPAIR_CREW`) | `crew-duong-so-2-1@roadguard.local` (A)<br>`crew-duong-so-2-2@roadguard.local` (B) | `pm-duong-so-2@roadguard.local`<br>`supervisor-b@roadguard.local` | Dự án **Đường số 2**<br>Ảnh: `D:\RoadGuard-Bo-Test\FE-Test-Images\03-Duong-so-2\`<br>Tim tuyến GPS: `D:\RoadGuard-Bo-Test\Bản chính\03-Duong-so-2\GeoJSON-tham-chieu\DJI_0151.centerline-DEMO.geojson` | `8081` |
| **Box 2** | **Reporter** (`REPORTER`) | `reporter-kenh-dong-1@roadguard.local` (R1)<br>`reporter-kenh-dong-2@roadguard.local` (R2 — test cách ly quyền) | `supervisor-a@roadguard.local`<br>`pm-kenh-dong@roadguard.local` | Dự án **Kênh Đông** (`6aa0c5d5-bc32-5ba5-b5db-366760cad63f`)<br>Ảnh: `D:\RoadGuard-Bo-Test\FE-Test-Images\02-Kenh-Dong\`<br>Tim tuyến GPS: `D:\RoadGuard-Bo-Test\Bản chính\01-Kenh-Dong-ven-kenh\Tim-tuyen-chia-100m.geojson` | `8082` |
| **Box 3** | **Drone Operator** (`DRONE_OPERATOR`) | `operator-kenh-dong@roadguard.local`<br>`operator-duong-so-2@roadguard.local` (ca DECLINE / W32) | `pm-kenh-dong@roadguard.local` | Dự án `6aa0c5d5-bc32-5ba5-b5db-366760cad63f`<br>Mission seed B6: `f22c7056-511b-428e-a5d0-2d1883b0f552` (`b6-local-g1`, `OFFERED`)<br>MP4: `D:\RoadGuard-Bo-Test\Bản chính\01-Kenh-Dong-ven-kenh\01-Bay-di\Clip-100m\KD-V-01..04-DJI_0166.mp4`<br>SRT: `D:\RoadGuard-Bo-Test\B6-local-results\Mobile-SRT\KD-V-01..04-DJI_0166-*.srt`<br>AI Survey V2 đối chiếu: `datasetId=aca7d53f-e977-4a2a-9843-10c7e486364b`, `jobId=178270b6-82a5-46a9-aa8f-b7dde8187fe4` | `8083` |

---

## 2. Phân quyền sửa file tuyệt đối giữa 3 Box Chat (Chống xung đột Git)

| Box | Đường dẫn ĐƯỢC PHÉP sửa / tạo mới | Đường dẫn **CẤM SỬA** (Shared / Read-only khi chạy song song) |
| --- | --- | --- |
| **Box 1 · Crew** | `app/(crew)/**`, `src/api/crewTaskR4Api.ts`, `src/api/crew*.ts`, `src/components/crew/**`, `src/hooks/useCrew*.ts`, `src/hooks/useFastTrack*.ts`, `src/hooks/useRepair*.ts`, `tests/e2e/crew-r4/**` | `app/_layout.tsx`, `app/index.tsx`, `app/(auth)/**`, `src/api/client.ts`, `src/api/authApi.ts`, `src/api/uploads.ts`, `src/constants/routes.ts`, `src/design-tokens.ts`, `src/components/{AppHeader,BottomNav,Button,Card,StatusBadge,SafeAreaScreen}.tsx`, `src/components/map/RoadGuardMapLibre.tsx`, `package.json`, `AGENTS.md`, mọi file thuộc 2 vai trò còn lại |
| **Box 2 · Reporter** | `app/(reporter)/**`, `src/api/reporter*.ts`, `src/components/reporter/**`, `src/store/reporter*.ts`, `tests/e2e/reporter-r4/**` | Như trên + mọi file Crew/Drone |
| **Box 3 · Drone** | `app/(drone)/**`, `src/api/drone*.ts`, `src/api/operator*.ts`, `src/components/drone/**`, `src/hooks/useOperator*.ts`, `tests/e2e/drone-b6/**` | Như trên + mọi file Crew/Reporter |

> **Xử lý khi phát hiện thiếu sót ở file dùng chung:** Nếu bất kỳ Box nào cần bổ sung ở file dùng chung (ví dụ thêm prop bật lớp vệ tinh trong `RoadGuardMapLibre.tsx` hoặc route mới trong `routes.ts`), **không tự sửa trực tiếp khi 2 Box kia đang chạy** — hãy tạo wrapper riêng trong `src/components/<role>/` hoặc ghi rõ `SHARED_FILE_PATCH_NEEDED` kèm file/line/patch trong báo cáo cuối để gom 1 lượt an toàn.

---

## 3. Quy chuẩn UI & Luật Cấm Hard-code bắt buộc cho cả 3 Box

Mọi màn hình triển khai thật trong `app/` và `src/` phải tuân thủ đồng thời `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `.agents/skills/roadguard-mobile-ui/SKILL.md` và `docs/design/shared-390/LAYOUT-GUIDE.md`:

1. **Chuẩn thị giác 390 px đã duyệt:** Giữ bố cục, khoảng cách, bảng màu `src/design-tokens.ts`, 6 cỡ chữ, thanh dưới 4 tab, timeline/stepper theo trạng thái thật từ BE, và nút chuyển **Vệ tinh / Bản đồ** (OpenStreetMap ↔ Esri World Imagery) trên mọi màn có bản đồ.
2. **Ranh giới bản đồ theo vai trò:**
   - **Reporter:** Chỉ hiển thị vị trí GPS người dùng / điểm phản ánh `evidence[0]` + vòng sai số `0–60 m` trên nền đường phố hoặc vệ tinh. **Tuyệt đối không vẽ tuyến đường dự án.**
   - **Drone Operator:** Vẽ **đúng 2 `LineString`/`Polyline` mở** biểu diễn hai mép đường dịch `widthM / 2` trái/phải (không fill, không đóng vòng, không bịt đầu), chọn chặng làm nổi `[fromM, toM]` trên hai mép, dẫn đường Google Maps tới tim tuyến tại `fromM` (chỉ UI, không có trường điểm tiếp cận).
   - **Crew:** Bản đồ tuyến/điểm nhiệm vụ được giao + định vị lỗi.
3. **Hồ sơ:** Không hiển thị `Mã người dùng` (UUID) trong sheet/màn **Sửa hồ sơ** ở cả 3 vai trò.
4. **Cấm 100% hard-code / preview artifacts trong `app/` & `src/`:**
   - Không còn chuỗi `"Bản mẫu"`, `"Bản mẫu Drone"`, `"Bản mẫu Reporter"`.
   - Không còn nút lưới chọn màn (`#scenarios-btn`), sheet `Dữ liệu`, dropdown mô phỏng GPS, nút `Thử lỗi 409/412`, công tắc giả mất mạng, giả tiến độ `setTimeout`.
   - Không hard-code danh sách nhiệm vụ/phản ánh/địa danh mẫu (`ĐH.05`, `Vĩnh Lộc B`, `Cầu Bà Lát`, `Tân Kiên`, tên/email mẫu) làm fallback runtime.
5. **Quy tắc bảo mật & độ bền dữ liệu:** Không log token/password/OTP/signed URL; journal bền vững trước POST; giữ `Idempotency-Key` và body bất biến khi replay; timeout giữ `UNKNOWN_OUTCOME` và đối soát readback từ BE.

---

## 4. Kịch bản kiểm thử E2E chi tiết cho cả 3 Vai trò (Playwright 390×844 + API Docker thật + Web Driver API)

### A. Vai trò 1 — CREW (`REPAIR_CREW`) · 10 ca E2E

| Mã ca | Tên kịch bản | Web Driver API (BE) | Mobile API & Màn hình (`app/(crew)/`) | Điều kiện đạt (Assertion) |
| --- | --- | --- | --- | --- |
| `C-01` | Đăng nhập, Role Guard & Hồ sơ | — | `POST /auth/login` (`crew-duong-so-2-1`), `app/(crew)/home.tsx`, `profile.tsx` | Vào đúng `/(crew)/home`; tài khoản PM/Sup bị chặn bằng `WEB_ONLY_ROLE_MESSAGE`; `Sửa hồ sơ` **không** hiện `Mã người dùng`; `0` console error, `0` chuỗi `"Bản mẫu"`. |
| `C-02` | Ghim chính sách V1→V2 & Chuyển giao 1 lần A→B | `W01–W05` (PM đảm bảo chính sách V1 đủ 6 mã) → `W19/W20` (giao `crew-1`) → `W03/W05` (phát hành V2) → `W21` (chuyển sang `crew-2`, tiêu 1/1 lượt) | `M01`, `M02`, `M03` (`crew-2`), `M05` | Trên UI `crew-2`: **chỉ có nút Nhận** (không có Từ chối). Nhận online `M03` → tải gói `M05` vẫn ghim đúng **V1**. `crew-1` gửi từ phân công cũ bị từ chối (`assignment_revoked`). |
| `C-03` | Nhận online & Chuẩn bị gói Offline (`M05/M06`) | `W19/W20` tạo & giao nhiệm vụ có ảnh tham chiếu PM | `M01`, `M02`, `M03`, `M05`, `M06` | Không cho làm offline trước khi `M05` + toàn bộ ảnh `M06` hoàn tất & khớp hash. Ảnh tham chiếu PM tách hẳn khỏi bộ ảnh Crew. |
| `C-04` | Khảo sát `SURVEY` (0 lỗi & có lỗi, luật 3–5 ảnh `B3-PHOTO`) | `W19/W20` giao `SURVEY` | `M03`, `M05`, chụp/chọn ảnh từ `03-Duong-so-2`, `M07`, `M08`, `M09` | Ca 0 lỗi: `M09` gửi `[]` + `zeroFindings=true` thành công. Ca có lỗi: `< 3` ảnh khóa nộp; đủ `5` ảnh dừng thêm ảnh, cho thay ảnh mờ trước nộp; thử gửi `2` hoặc `6` ảnh bị chặn (`photo_set_incomplete`). |
| `C-05` | Xác minh hiện trường `FIELD` (`H-M02`) | `W19/W20` giao `FIELD` có `verificationTargets` | `M03`, `M05`, `M07` (`outcome`), `M08`, `M09` | Payload `M07` chỉ gửi `outcome`, **không** gửi `round`; test payload trộn `round` + `outcome` bị BE/validator từ chối. |
| `C-06` | Fast Track Ổ gà nhỏ (tính `volumeM3` 9 chữ số thập phân) | `W22`, `W23` (PM hậu kiểm `ACCEPT` / `TO_NORMAL`) | `M05` (chính sách ghim), đo `300×200×30 mm` → `0.001800000 m³`, `3–5` ảnh trước (có GPS `0–60 m`), `3–5` ảnh sau (không GPS, giữ giờ ký), `offline/sync` → `M31` → `M30` → `M26–M29` → `M07` → `M08` | UI hiển thị đúng `0.001800000 m³` (dùng tích nguyên, không sai số float). `performedAt` = `max(capturedAt)` bộ trước; `finishedAt` = `max(capturedAt)` bộ sau. PM hậu kiểm `W22/W23` thấy đủ ảnh & số đo. |
| `C-07` | Gói sửa `NORMAL` đầy đủ + Luật vòng GPS ảnh sau | `W24/W25` (PM trình gói) → `W27` (Sup duyệt `APPROVED`) → `W28` (PM giao Crew) | `M03`, `M05`, `3–5` ảnh trước + `3–5` ảnh sau, `M07`, `M08`, `M10` | Ảnh sau `≤ 60 m`: nhận bình thường; `> 60–120 m`: nhận kèm cảnh báo; `> 120 m`: cho chụp giữ nháp nhưng **khóa nộp** (`normal_photo_outside`). `M10` nộp đúng `requiredResultIds`. |
| `C-08` | `NORMAL` nhiều vòng: `REWORK` + `VERIFY_AGAIN` + `ACCEPT` + Fast Track phát sinh (`H-M01`, `H-M02`) | `W29/W30` (PM chấm D1=`ACCEPT`, D2=`REWORK`, D3=`VERIFY_AGAIN` mở vòng 2) → cuối cùng `W30` duyệt hết + `W31` (Sup nghiệm thu cuối) | `M08` (phát hiện `nextRound`), tải lại `M05` vòng 2 (KHÔNG gọi `M03` lại), `M07` (D2: `3–5` trước + `3–5` sau mới; D3: `kind=VERIFICATION`, `round`, `verificationTargetId=pointId`, không có `outcome`, `3–5` ảnh hiện trạng), `M08`, `M10` | Trước khi gửi D3, `M08` báo `pendingVerificationTargetIds` chứa `pointD3`. `M10` chỉ gửi `[D2_result, D3_result]` (không gồm D1 kế thừa hay D4 Fast Track). Sau `M10`, `routeReleased=false`; **chỉ mở khóa tuyến sau `W31`**. |
| `C-09` | `NORMAL` trễ hạn & hết bảo hành sau giao (`H-M04`) | Gói `NORMAL` quá hạn / gần hạn, `W29/W30/W31` | `M07`, `M08`, `M10` | Quá hạn vẫn cho nộp (`lateAccepted=true`), hiển thị nhãn trễ tách biệt cảnh báo GPS, không đóng tuyến sớm trước `W31`. |
| `C-10` | Mất mạng, Replay `UNKNOWN_OUTCOME`, Bản đồ Vệ tinh | — | Playwright `context.setOffline(true/false)`, `M07/M08`, `task-map.tsx` | Timeout giữ `UNKNOWN_OUTCOME`, đối soát `M08` trước khi retry; replay giữ nguyên `Idempotency-Key` & `clientResultId`; batch lỗi 1 dòng tách batch mới chỉ cho dòng `RETRY`. Bản đồ chuyển **Vệ tinh ↔ Bản đồ** mượt, `0` lỗi console. |

---

### B. Vai trò 2 — REPORTER (`REPORTER`) · 8 ca E2E

| Mã ca | Tên kịch bản | Web Driver API (BE) | Mobile API & Màn hình (`app/(reporter)/`) | Điều kiện đạt (Assertion) |
| --- | --- | --- | --- | --- |
| `R-01` | Đăng nhập, Hồ sơ & Bản đồ vị trí hiện tại (Gửi phản ánh) | — | `POST /auth/login` (`reporter-kenh-dong-1`), `report.tsx`, `account.tsx`/`profile.tsx` | Màn **Gửi phản ánh** có bản đồ vị trí hiện tại + vòng sai số GPS + nút **Định vị lại** + nút chuyển **Vệ tinh / Bản đồ**; **tuyệt đối không có lớp tuyến dự án**. `Sửa hồ sơ` không hiện `Mã người dùng`. |
| `R-02` | Tải bằng chứng `M20–M24` lên MinIO thật (`19106`) | — | `M20`, `M21`, `PUT` MinIO presigned URL, `M22` (202), `M23` (`VERIFIED`), `M24` (`fileVersion`) dùng ảnh `02-Kenh-Dong` | Tách `uploadId` & `fileId`; PUT MinIO không gửi Cookie/Bearer; giữ đúng **thứ tự chụp** kể cả khi ảnh thứ 2 upload xong trước ảnh 1. |
| `R-03` | Tạo phản ánh `M11` & Chặn GPS sai (`M11-FIRST`) | — | `M11` (`POST /api/v1/reports`) | `evidence[0]` có `CAPTURE` và `0 ≤ accuracyMeters ≤ 60` (test biên `60 m` đạt) → `201`. Ảnh đầu `60.0001 m`, thiếu accuracy, hoặc `UNKNOWN/EXIF/MANUAL` → `400` ngay cả khi ảnh 2 có GPS hợp lệ. |
| `R-04` | Idempotency `M11` & Tạo nhiều lỗi độc lập (`M11-NEW`, `H-M03`) | — | `M11` lặp cùng khóa; nút **Thêm lỗi phản ánh** tạo R18 | Cùng khóa + cùng payload → `201` trả cùng `reportId`; đổi thứ tự ảnh với cùng khóa (khi cả 2 đều hợp lệ) → `409`. R18 có `reportId`, GPS và trạng thái độc lập, không làm đổi R17. |
| `R-05` | Supervisor yêu cầu bổ sung (`W09`) & Reporter bổ sung `M14` (`M14-PIN`) | `W36` (`supervisor-a`) → `W07` → `W09` (`POST /cases/{caseId}/supplement-requests`) | `be_get_reports`, `M12` (lấy `ETag`), `M13` (đọc `supplementRequest`), `M20–M24` (ảnh `CAPTURE` mới `0–60 m`), `M14` (`If-Match`) | UI mở nút bổ sung từ `M13` (`requestId/reasonCode/message`). Thử gửi `If-Match` cũ → bắt `412`, tải lại `M12` lấy ETag mới → gửi `M14` thành công trên **cùng `reportId`** (không tạo report mới). |
| `R-06` | Supervisor điều phối (`W08`) & Khóa bổ sung sau điều phối (`409`) | `W07` → `W08` (`POST /cases/{caseId}/route` vào tuyến Kênh Đông đạt) | `M12`, `M14` | `M12` `routingStatus` chuyển `UNASSIGNED` → `ASSIGNED` (chỉ 2 giá trị này). Thử gọi `M14` bổ sung sau `W08` → BE trả `409`, UI báo rõ và khóa gửi lại. |
| `R-07` | PM xác minh, kết luận & công bố chọn lọc (`B4-REPORT`) + Cách ly quyền | `W37` (`pm-kenh-dong`) → `W10` → `W15` → `W11` → `W46` (lấy ETag Case) → `W45` (`POST /cases/{caseId}/publications` cho riêng R17) | `M12`, `M13` (`reporter-kenh-dong-1` & `reporter-kenh-dong-2`) | Trước `W45`: tiến độ `M13` chưa đổi. Sau `W45` cho R17: R17 hiện tiến độ đã công bố (`1/1`), R18 giữ nguyên (`0/1`), không lộ dữ liệu nội bộ Crew/PM. `reporter-kenh-dong-2` đọc R17 bị chặn `403/404`. |
| `R-08` | Timeline 5 bước, Bản đồ vị trí phản ánh + Vệ tinh, Offline & Đánh giá | — | `track.tsx`, `report-detail.tsx`, `feedback.tsx`, `uploads.tsx` | Timeline khớp 100% trạng thái `M12/M13`; bản đồ chi tiết & toàn bộ phản ánh hiển thị đúng pin `evidence[0]` + chuyển **Vệ tinh / Bản đồ** (0 tuyến dự án); mất mạng giữ nháp bền vững; hoàn tất cho đánh giá 1–5 sao. |

---

### C. Vai trò 3 — DRONE OPERATOR (`DRONE_OPERATOR`) · 9 ca E2E

| Mã ca | Tên kịch bản | Web Driver API (BE) | Mobile API & Màn hình (`app/(drone)/`) | Điều kiện đạt (Assertion) |
| --- | --- | --- | --- | --- |
| `D-01` | Đăng nhập, Hộp chuyến bay (`M15`) & Chi tiết snapshot (`M16`) | — | `POST /auth/login` (`operator-kenh-dong`), `M15`, `M16` (`f22c7056-511b-428e-a5d0-2d1883b0f552`), `profile.tsx` | Hiển thị đúng chuyến `OFFERED`, đọc `ETag`, `uploadTargetId`, `geometryVersion=b6-local-g1`, 4 chặng (`L1..L4`). `Sửa hồ sơ` không hiện `Mã người dùng`. |
| `D-02` | Chọn Drone (`M32`), Nhận một lần (`M17 ACCEPT`) & Từ chối (`M17 DECLINE`) | `W32` (`pm-kenh-dong` tạo thêm 1 chuyến cho `operator-duong-so-2` để test `DECLINE`) | `M32`, `M17` (`ACCEPT` với `droneId=6397ce56-86fa-5b6f-a45a-6b2cf82f4f18`, `reason=null`; ca phụ `DECLINE` với `droneId=null` + lý do) | Nhận một lần cho toàn chuyến; sau `ACCEPT` mở danh sách chặng; `DECLINE` yêu cầu lý do và cập nhật trạng thái đúng. |
| `D-03` | Bản đồ B6 hai mép đường mở, Vệ tinh & Dẫn đường `fromM` (`H-M05`) | `W39` (đối chiếu `centerline`, `sections[]`) | `survey-map.tsx`, `request-detail.tsx`, `work-package.tsx` | Vẽ **đúng 2 `LineString`/`Polyline` mở** (không fill, không đóng vòng, không bịt đầu), dịch pháp tuyến `widthM / 2` theo từng đoạn (`3/4/5/10 m` trên stack local và ca kiểm đơn vị 9 km `3/4/5 m`). Chọn chặng chỉ làm nổi `[fromM, toM]` trên cả hai mép. Nút chỉ đường Google Maps trỏ đúng điểm tim tại `fromM` (chỉ UI, không có trường điểm tiếp cận). Chuyển **Vệ tinh ↔ Bản đồ** mượt. |
| `D-04` | Multipart Upload MP4 thật + SRT lên MinIO (`M25–M29`) | — | `M25` (`SURVEY_VIDEO` cho `KD-V-01-DJI_0166.mp4` & `TELEMETRY` cho `KD-V-01-DJI_0166-11.srt`, dùng `uploadTargetId` của `M16`) → `M26` → `PUT` MinIO → `M27` (`202`) → `M28` (`VERIFIED`) → `M29` (`fileVersion`) | Tách tiến độ byte khỏi độ phủ; không gửi token tới MinIO; lấy đủ `videoFileId` & `telemetryFileId` đã `VERIFIED`. |
| `D-05` | Gắn clip đủ 4 chặng (`M18`) & Đọc độ phủ (`M19`) | — | `M18` lần lượt cho L1 `[0,10)`, L2 `[10,15)`, L3 `[15,19)`, L4 `[19,22)` (`KD-V-01..04` + SRT tương ứng), `M16` (làm mới ETag giữa mỗi lần gắn), `M19` | Sau `M18` chặng 1 (`202`): UI hiện `"Đang kiểm tra clip"`, **không** báo hoàn tất, 3 chặng còn lại vẫn yêu cầu clip. Sau đủ 4 chặng: `M19` xác nhận tổng GPS 22 m, phủ 3/4/5/10 m trên 4 đoạn. |
| `D-06` | Stale ETag (`412`), Timeout Replay (`UNKNOWN_OUTCOME`) & Nộp bù 1 chặng (`W34`) | `W34` (`pm-kenh-dong` yêu cầu bổ sung riêng 1 chặng) | `M18` (`If-Match` cũ → `412`), replay cùng `Idempotency-Key`, nộp clip thay thế kèm `replacesClipId` | `412` tự tải lại `M16` ETag và cho gửi lại; timeout giữ `UNKNOWN_OUTCOME` và đối soát `M19`; thay 1 chặng giữ nguyên 3 clip đạt còn lại. |
| `D-07` | PM xác nhận bề rộng dải (`W33` + `confirmDroneStrips`) & Đồng bộ về Mobile | `W33` (`pm-kenh-dong`) → `GET /api/v1/files/{fileId}/content` → `POST .../strip-confirmations` (kèm `reviewIds` + ETag mới nhất) | `M16`, `M19` | Trước xác nhận bề rộng, chỉ đủ GPS chưa coi là xong trên Web; sau `confirmDroneStrips`, Mobile đọc lại `M16/M19` thấy trạng thái đã cập nhật đồng bộ. |
| `D-08` | Chống nhầm chuyến trùng tên & Dự phòng khi tắt WebGL | `W32` tạo 2 chuyến cùng tên tuyến | `requests.tsx`, `request-detail.tsx`, `survey-map.tsx` | Chọn theo `missionId`/`legId` ổn định; tắt WebGL hiển thị thông tin lý trình/khoảng thiếu bằng chữ sạch, không crash. |
| `D-09` | Đối chiếu AI thật Survey V2 & trạng thái `aiState=NOT_CONNECTED` ở B6 | `GET /projects/6aa0c5d5-bc32-5ba5-b5db-366760cad63f/ai-videos?datasetId=aca7d53f-e977-4a2a-9843-10c7e486364b`, `GET /processing-jobs/178270b6-82a5-46a9-aa8f-b7dde8187fe4`, `GET /ai-jobs/{jobId}/detections?offset=0&limit=20` (3 trang = 42 dòng), `GET /files/{frameFileId}/content` (12 JPEG) | `M19` | Xác nhận B6 hiện trả `aiState=NOT_CONNECTED` (UI không giả mạo AI đã duyệt), đồng thời ghi nhận smoke test AI thật 42 detections / 12 ảnh JPEG từ Docker đạt HTTP 200. |

---

## 5. Ba Prompt Chạy Song Song (Copy-Paste trực tiếp vào 3 Box Chat)

### Prompt cho Box 1 — CREW (`REPAIR_CREW`)

```text
Bạn phụ trách **Box 1 — Vai trò CREW (`REPAIR_CREW`)** trong repo `d:\Project FE\FE_Drone_mb\FE_Drone_Mobile` (nhánh `anh-new`).

### 1. Nguồn bắt buộc đọc trước khi làm
- Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `.agents/skills/roadguard-mobile-ui/SKILL.md`, `docs/design/shared-390/LAYOUT-GUIDE.md`.
- Đọc spec điều phối 3 box: `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`.
- Đọc hợp đồng R4 Crew: `docs/roadguard/r4/SHARED-RULES.md`, `docs/roadguard/r4/MOBILE/MOBILE.md`, `docs/roadguard/r4/MOBILE/API-INDEX.md` (`M01–M10`, `M25–M31`, `be_post_projects_projectId_offline_sync`), `docs/roadguard/r4/MOBILE/crew-task-capture-v3.json` và bản mẫu UI đã duyệt `docs/design/crew-390/`.

### 2. Môi trường Docker thật & Tài khoản cô lập cho Box 1
- API: `http://192.168.1.17:18106/api/v1` (Health: `http://192.168.1.17:18106/health`, MinIO: `http://192.168.1.17:19106`).
- Đảm bảo `.env.local` (gitignored, không commit) đặt `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.17:18106/api/v1`.
- Lấy mật khẩu runtime bằng lệnh `docker exec roadguard-b6-local-api-1 cat /handoff/demo-accounts.json | ConvertFrom-Json` (**tuyệt đối không hard-code hay in mật khẩu vào code/log/commit**).
- Tài khoản Box 1 (chỉ dùng cụm **Đường số 2** để không đụng Box 2 & Box 3):
  - Mobile: `crew-duong-so-2-1@roadguard.local` (Crew A), `crew-duong-so-2-2@roadguard.local` (Crew B).
  - Web Driver API: `pm-duong-so-2@roadguard.local`, `supervisor-b@roadguard.local`.
- Dữ liệu media test: `D:\RoadGuard-Bo-Test\FE-Test-Images\03-Duong-so-2\` và tim tuyến `D:\RoadGuard-Bo-Test\Bản chính\03-Duong-so-2\GeoJSON-tham-chieu\DJI_0151.centerline-DEMO.geojson` (giữ nguyên thư mục, chỉ đọc).
- Chạy Expo Web cô lập ở cổng **8081** (`npx expo start --web --port 8081`).

### 3. Phạm vi sửa file (CHỐNG XUNG ĐỘT — TUYỆT ĐỐI TUÂN THỦ)
- **CHỈ ĐƯỢC SỬA/TẠO:** `app/(crew)/**`, `src/api/crewTaskR4Api.ts`, `src/api/crew*.ts`, `src/components/crew/**`, `src/hooks/useCrew*.ts`, `src/hooks/useFastTrack*.ts`, `src/hooks/useRepair*.ts`, `tests/e2e/crew-r4/**`.
- **CẤM SỬA FILE DÙNG CHUNG** (`app/_layout.tsx`, `app/(auth)/**`, `src/api/client.ts`, `src/api/uploads.ts`, `src/constants/routes.ts`, `src/design-tokens.ts`, `src/components/map/RoadGuardMapLibre.tsx`, `package.json`, `AGENTS.md`, hay bất kỳ file Reporter/Drone nào). Nếu gặp blocker ở file dùng chung, bọc wrapper trong `src/components/crew/` hoặc báo rõ `SHARED_FILE_PATCH_NEEDED`.

### 4. Nhiệm vụ triển khai & Kiểm thử
1. **Nối API R4 thật cho toàn bộ luồng Crew (`M01–M10`, `M25–M31`, `offline/sync`):**
   - Bổ sung adapter CrewTask R4 (`src/api/crewTaskR4Api.ts`) chạy song song sạch với `crewApi.ts` theo dữ liệu BE.
   - Đảm bảo đủ luật R4 B5: nhận online (`M03`) + tải gói (`M05/M06`) trước offline; mỗi bộ ảnh Crew đúng **3–5 ảnh** (dừng ở 5, cho thay ảnh mờ trước nộp, chặn `<3` hoặc `>5`); thể tích ổ gà nhỏ tính bằng `BigInt` (`lengthMm * widthMm * depthMm / 1_000_000_000`) gửi chuỗi **đủ 9 chữ số thập phân** (`0.001800000`); `M07` tách hẳn `FIELD` (`outcome`) và `NORMAL` (`round` + `verificationTargetId`, cấm trộn); `M08` đọc cả `pendingDefectIds` & `pendingVerificationTargetIds`; `M10` chỉ gửi `requiredResultIds` của vòng hiện hành; tuyến chỉ mở sau `W31`.
   - Giao diện trong `app/(crew)/` bám chuẩn 390 px, có chuyển **Vệ tinh / Bản đồ**, bỏ `Mã người dùng` trong Sửa hồ sơ, và **0% hard-code / `"Bản mẫu"` / mô phỏng**.
2. **Viết & chạy bộ test Playwright E2E đầy đủ (`tests/e2e/crew-r4/`) ở 390×844** cho toàn bộ 10 ca `C-01` → `C-10` trong spec (dùng Web Driver API `W01–W05`, `W17–W31`, `W40`, `W42` để điều phối trọn vẹn vòng đời Crew trên Docker thật `http://192.168.1.17:18106`).
3. **Bàn giao:** Chạy `npm run typecheck`, unit/regression tests liên quan Crew, và toàn bộ Playwright `C-01..C-10`; chụp ảnh bằng chứng 390×844; báo rõ kết quả từng ca, `0` lỗi console, `git diff --stat`, và commit local trên `anh-new` (không push).
```

---

### Prompt cho Box 2 — REPORTER (`REPORTER`)

```text
Bạn phụ trách **Box 2 — Vai trò REPORTER (`REPORTER`)** trong repo `d:\Project FE\FE_Drone_mb\FE_Drone_Mobile` (nhánh `anh-new`).

### 1. Nguồn bắt buộc đọc trước khi làm
- Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `.agents/skills/roadguard-mobile-ui/SKILL.md`, `docs/design/shared-390/LAYOUT-GUIDE.md`.
- Đọc spec điều phối 3 box: `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`.
- Đọc hợp đồng R4 Reporter: `docs/roadguard/r4/SHARED-RULES.md`, `docs/roadguard/r4/MOBILE/MOBILE.md`, `docs/roadguard/r4/MOBILE/API-INDEX.md` (`be_get_reports`, `M11–M14`, `M20–M24`) và bản mẫu UI đã duyệt `docs/design/reporter-390/`.

### 2. Môi trường Docker thật & Tài khoản cô lập cho Box 2
- API: `http://192.168.1.17:18106/api/v1` (Health: `http://192.168.1.17:18106/health`, MinIO: `http://192.168.1.17:19106`).
- Đảm bảo `.env.local` (gitignored, không commit) đặt `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.17:18106/api/v1`.
- Lấy mật khẩu runtime bằng `docker exec roadguard-b6-local-api-1 cat /handoff/demo-accounts.json | ConvertFrom-Json` (**tuyệt đối không hard-code hay in mật khẩu vào code/log/commit**).
- Tài khoản Box 2 (cô lập luồng Case/Report **Kênh Đông**):
  - Mobile: `reporter-kenh-dong-1@roadguard.local` (R1), `reporter-kenh-dong-2@roadguard.local` (R2 — test cách ly dữ liệu).
  - Web Driver API: `supervisor-a@roadguard.local` (`W36`, `W07`, `W08`, `W09`), `pm-kenh-dong@roadguard.local` (`W37`, `W10`, `W11`, `W15`, `W46`, `W45`).
- Dữ liệu media test: `D:\RoadGuard-Bo-Test\FE-Test-Images\02-Kenh-Dong\` và tọa độ trên tim tuyến `D:\RoadGuard-Bo-Test\Bản chính\01-Kenh-Dong-ven-kenh\Tim-tuyen-chia-100m.geojson` (giữ nguyên thư mục, chỉ đọc).
- Chạy Expo Web cô lập ở cổng **8082** (`npx expo start --web --port 8082`).

### 3. Phạm vi sửa file (CHỐNG XUNG ĐỘT — TUYỆT ĐỐI TUÂN THỦ)
- **CHỈ ĐƯỢC SỬA/TẠO:** `app/(reporter)/**`, `src/api/reporter*.ts`, `src/components/reporter/**`, `src/store/reporter*.ts`, `tests/e2e/reporter-r4/**`.
- **CẤM SỬA FILE DÙNG CHUNG** (`app/_layout.tsx`, `app/(auth)/**`, `src/api/client.ts`, `src/api/uploads.ts`, `src/constants/routes.ts`, `src/design-tokens.ts`, `src/components/map/RoadGuardMapLibre.tsx`, `package.json`, `AGENTS.md`, hay bất kỳ file Crew/Drone nào). Nếu gặp blocker ở file dùng chung, bọc wrapper trong `src/components/reporter/` hoặc báo rõ `SHARED_FILE_PATCH_NEEDED`.

### 4. Nhiệm vụ triển khai & Kiểm thử
1. **Nối API R4 thật cho toàn bộ luồng Reporter (`be_get_reports`, `M11–M14`, `M20–M24`):**
   - Upload thật lên MinIO qua `M20–M24` (PUT presigned không kèm Cookie/Bearer, lưu ETag từng part, chờ `VERIFIED` & lấy `fileVersion`, giữ đúng thứ tự chụp).
   - `M11`: 1 Report = 1 lỗi = 1 GPS tại `evidence[0]` (`CAPTURE`, `0–60 m`; chặn `60.0001 m` / `UNKNOWN` / `EXIF`); giữ nguyên `Idempotency-Key` khi replay; nút **Thêm lỗi phản ánh** tạo nháp và `reportId` mới độc lập.
   - `M12` + `M13`: `routingStatus` chỉ gồm `UNASSIGNED | ASSIGNED`; tiến độ & yêu cầu bổ sung đọc từ `M13` (chỉ cập nhật khi PM công bố `W45`).
   - `M14`: trả lời yêu cầu bổ sung `W09` bằng ảnh đầu `CAPTURE` mới (`0–60 m`), giữ `reportId` + `If-Match` từ `M12`, xử lý `412` (reload ETag) và `409` (sau `W08`).
   - Giao diện trong `app/(reporter)/` bám chuẩn 390 px: có **bản đồ vị trí hiện tại** trong màn Gửi phản ánh + bản đồ Chi tiết/Danh sách + nút **Vệ tinh / Bản đồ** (**tuyệt đối KHÔNG vẽ tuyến đường dự án**), timeline 5 bước từ trạng thái thật, bỏ `Mã người dùng` trong Sửa hồ sơ, và **0% hard-code / `"Bản mẫu"` / dropdown mô phỏng GPS / nút thử lỗi**.
2. **Viết & chạy bộ test Playwright E2E đầy đủ (`tests/e2e/reporter-r4/`) ở 390×844** cho toàn bộ 8 ca `R-01` → `R-08` trong spec (dùng Web Driver API `W36`, `W07`, `W08`, `W09`, `W37`, `W10`, `W11`, `W15`, `W46`, `W45` để chạy trọn luồng từ tạo báo cáo → yêu cầu bổ sung → bổ sung → điều phối → xác minh → công bố tiến độ).
3. **Bàn giao:** Chạy `npm run typecheck`, regression tests liên quan Reporter, và toàn bộ Playwright `R-01..R-08`; chụp ảnh bằng chứng 390×844; báo rõ kết quả từng ca, `0` lỗi console, `git diff --stat`, và commit local trên `anh-new` (không push).
```

---

### Prompt cho Box 3 — DRONE OPERATOR (`DRONE_OPERATOR`)

```text
Bạn phụ trách **Box 3 — Vai trò DRONE OPERATOR (`DRONE_OPERATOR`)** trong repo `d:\Project FE\FE_Drone_mb\FE_Drone_Mobile` (nhánh `anh-new`).

### 1. Nguồn bắt buộc đọc trước khi làm
- Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `.agents/skills/roadguard-mobile-ui/SKILL.md`, `docs/design/shared-390/LAYOUT-GUIDE.md`.
- Đọc spec điều phối 3 box: `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`.
- Đọc hợp đồng R4 Drone B6: `docs/roadguard/r4/SHARED-RULES.md` (§5 B6 hai mép đường), `docs/roadguard/r4/MOBILE/MOBILE.md`, `docs/roadguard/r4/MOBILE/API-INDEX.md` (`M15–M19`, `M25–M29`, `M32`), `D:\RoadGuard-Bo-Test\B6-local-results\README.md`, `D:\RoadGuard-Bo-Test\HUONG-DAN-FE-TEST-ANH.md` và bản mẫu UI đã duyệt `docs/design/drone-390/`.

### 2. Môi trường Docker thật & Tài khoản cô lập cho Box 3
- API: `http://192.168.1.17:18106/api/v1` (Health: `http://192.168.1.17:18106/health`, MinIO: `http://192.168.1.17:19106`).
- Đảm bảo `.env.local` (gitignored, không commit) đặt `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.17:18106/api/v1`.
- Lấy mật khẩu runtime bằng `docker exec roadguard-b6-local-api-1 cat /handoff/demo-accounts.json | ConvertFrom-Json` (**tuyệt đối không hard-code hay in mật khẩu vào code/log/commit**).
- Tài khoản & Fixture B6 thật trên Docker:
  - Mobile chính: `operator-kenh-dong@roadguard.local` — Project `6aa0c5d5-bc32-5ba5-b5db-366760cad63f`, Mission `f22c7056-511b-428e-a5d0-2d1883b0f552` (`b6-local-g1`, `OFFERED`, 4 chặng L1..L4), Drone `6397ce56-86fa-5b6f-a45a-6b2cf82f4f18` (lấy động từ `M32`).
  - Mobile phụ (cho ca `DECLINE` / `W32` độc lập): `operator-duong-so-2@roadguard.local`.
  - Web Driver API: `pm-kenh-dong@roadguard.local` (`W32`, `W38`, `W33`, `W34`, `confirmDroneStrips`, `GET /files/{fileId}/content`, và đối chiếu AI Survey V2 `datasetId=aca7d53f-e977-4a2a-9843-10c7e486364b`, `jobId=178270b6-82a5-46a9-aa8f-b7dde8187fe4`).
- Dữ liệu media test (giữ nguyên thư mục, chỉ đọc):
  - MP4: `D:\RoadGuard-Bo-Test\Bản chính\01-Kenh-Dong-ven-kenh\01-Bay-di\Clip-100m\KD-V-01-DJI_0166.mp4` .. `KD-V-04-DJI_0166.mp4`
  - SRT ghép tương ứng L1 `[0,10)`, L2 `[10,15)`, L3 `[15,19)`, L4 `[19,22)`: `D:\RoadGuard-Bo-Test\B6-local-results\Mobile-SRT\KD-V-01-DJI_0166-11.srt` .. `KD-V-04-DJI_0166-4.srt`
- Chạy Expo Web cô lập ở cổng **8083** (`npx expo start --web --port 8083`).

### 3. Phạm vi sửa file (CHỐNG XUNG ĐỘT — TUYỆT ĐỐI TUÂN THỦ)
- **CHỈ ĐƯỢC SỬA/TẠO:** `app/(drone)/**`, `src/api/drone*.ts`, `src/api/operator*.ts`, `src/components/drone/**`, `src/hooks/useOperator*.ts`, `tests/e2e/drone-b6/**`.
- **CẤM SỬA FILE DÙNG CHUNG** (`app/_layout.tsx`, `app/(auth)/**`, `src/api/client.ts`, `src/api/uploads.ts`, `src/constants/routes.ts`, `src/design-tokens.ts`, `src/components/map/RoadGuardMapLibre.tsx`, `package.json`, `AGENTS.md`, hay bất kỳ file Crew/Reporter nào). Nếu gặp blocker ở file dùng chung, bọc wrapper trong `src/components/drone/` hoặc báo rõ `SHARED_FILE_PATCH_NEEDED`.

### 4. Nhiệm vụ triển khai & Kiểm thử
1. **Nối API R4 B6 thật cho toàn bộ luồng Drone Operator (`M15–M19`, `M25–M29`, `M32`):**
   - `M15` danh sách chuyến → `M16` snapshot (`ETag`, `uploadTargetId`, `route.centerline`, `route.sections[]`, `route.geometryVersion`, `legs[]`) → `M32` danh sách Drone đủ điều kiện → `M17` nhận một lần (`ACCEPT`) hoặc từ chối (`DECLINE`, `droneId=null` + lý do).
   - `M25–M29` upload multipart thật lên MinIO (`purpose=SURVEY_VIDEO` cho MP4 và `purpose=TELEMETRY` cho SRT, PUT presigned không gửi token, lưu ETag từng part, polling `M28` tới `VERIFIED`, đọc `M29` `fileVersion`).
   - `M18` gắn đúng 1 clip hiện hành mỗi `legId` kèm `videoFileId`, `telemetryFileId`, `geometryVersion` từ `M16`, `Idempotency-Key` UUID riêng và `If-Match` ETag mới nhất (làm mới `M16` giữa các lần gắn; `202` chỉ hiện `"Đang kiểm tra clip"`, đọc `M19` kiểm độ phủ/khoảng thiếu; không báo AI đã duyệt khi `aiState=NOT_CONNECTED`).
   - Giao diện trong `app/(drone)/` bám chuẩn 390 px: **vẽ đúng 2 `LineString`/`Polyline` mở biểu diễn hai mép đường** dịch `widthM / 2` (không fill, không đóng vòng, không bịt đầu), chọn chặng làm nổi `[fromM, toM]` trên hai mép, nút **Vệ tinh / Bản đồ**, nút **Chỉ đường Google Maps** trỏ tới tim tuyến tại `fromM` (chỉ UI, không có trường điểm tiếp cận), bỏ `Mã người dùng` trong Sửa hồ sơ, và **0% hard-code / `"Bản mẫu"` / mô phỏng**.
2. **Viết & chạy bộ test Playwright E2E đầy đủ (`tests/e2e/drone-b6/`) ở 390×844** cho toàn bộ 9 ca `D-01` → `D-09` trong spec (dùng Web Driver API `W32`, `W38`, `W33`, `W34`, `confirmDroneStrips`, `GET /files/{fileId}/content` + đối chiếu AI Survey V2 42 detections / 12 ảnh JPEG trên Docker thật `http://192.168.1.17:18106`).
3. **Bàn giao:** Chạy `npm run typecheck`, regression tests liên quan Drone, và toàn bộ Playwright `D-01..D-09`; chụp ảnh bằng chứng 390×844; báo rõ kết quả từng ca, `0` lỗi console, `git diff --stat`, và commit local trên `anh-new` (không push).
```
