# RoadGuard Mobile R4 · Spec Nền Dùng Chung, Ma Trận 45 Mã Hợp Đồng / 27 Ca E2E & 3 Prompt Vai Trò

**Ngày cập nhật:** 15/12/2026 (thay thế hoàn toàn bản `c55802b` theo `REVIEW-ANTI-MOBILE-R4.md`, `ANTI-R4-PRE-IMPLEMENT.md` và `ANTI-R4-PHASE0-REVIEW.md`)

**Nhánh làm việc:** `anh-new` · **BE tham chiếu:** nhánh `anh` tại `add85b31` (sandbox Docker `roadguard-b6-local`)
**Chế độ bàn giao:** Anti dựng nền chung (Phase 0) → dừng ở SHA nền cho Codex review → sau khi trưởng nhóm duyệt mới tách 3 worktree từ cùng SHA nền cho Crew, Reporter, Drone Operator → Anti tích hợp → Codex review độc lập.

---

## 1. Môi trường kiểm thử, Phạm vi dữ liệu & Quy tắc bảo mật

### A. Dự án đúng theo từng vai trò trong sandbox `roadguard-b6-local`

| Vai trò & Cổng Expo Web | Dự án & `projectId` (cấu hình test, KHÔNG hard-code vào app) | Tài khoản & Cách dùng |
| --- | --- | --- |
| **Crew · `8081`** | **Đường số 2** · `72f84201-c001-4000-8000-000000000002` | Mobile: `crew-duong-so-2-1@roadguard.local` (A), `crew-duong-so-2-2@roadguard.local` (B). Web driver: `pm-duong-so-2@roadguard.local`, `supervisor-b@roadguard.local`. Cần sandbox R4 đủ schema B1–B5, tuyến Crew thật, chính sách 6 mã, PM/Sup & A/B. |
| **Reporter · `8082`** | **Đường Kênh Đông** · `72f84201-c001-4000-8000-000000000001` | Mobile: `reporter-kenh-dong-1@roadguard.local` (R1), `reporter-kenh-dong-2@roadguard.local` (R2 — test cách ly). Web driver: `supervisor-a@roadguard.local`, `pm-kenh-dong@roadguard.local` (phiên riêng theo `runId`). `M11` không bắt Reporter chọn `projectId`; Supervisor đánh giá qua `W07`. |
| **Drone Operator · `8083`** | **B6 Drone Local Fixture** · `6aa0c5d5-bc32-5ba5-b5db-366760cad63f` (tuyến `e44db559-4149-5258-9b2b-467c0c284e3a`) | Mobile: lấy động từ `W40?role=OPERATOR&routeId=e44db559-4149-5258-9b2b-467c0c284e3a` (hiện trả 1 người: `operator-kenh-dong@roadguard.local`). Web driver: `pm-kenh-dong@roadguard.local` (phiên riêng theo `runId`). **Mission seed `f22c7056-511b-428e-a5d0-2d1883b0f552` chỉ đọc xem mẫu — không ACCEPT/DECLINE trong test lặp; tạo mission thử độc lập bằng `W32`.** |

### B. Kết nối mạng & bảo mật trong harness
- Kiểm IP LAN hiện hành và `docker port roadguard-b6-local-api-1 8080/tcp` + `docker port roadguard-b6-local-minio-1 9000/tcp` trước mỗi lượt chạy (không dùng IP cũ nếu DHCP đổi; đặt `EXPO_PUBLIC_API_BASE_URL` trong `.env.local` gitignored của từng checkout; không sửa host/query của presigned URL).
- **Bảo mật tài khoản:** **Tuyệt đối không in toàn bộ `/handoff/demo-accounts.json` ra terminal.** Harness chỉ đọc vào biến bộ nhớ của trình chạy, chọn đúng tài khoản theo key, chỉ ghi vai trò và HTTP status; che mật khẩu, token, OTP, GPS cá nhân và URL ký trong log, ảnh chụp, trace và HAR.
- **Không sửa tài khoản dùng chung khi test Profile** (`PATCH /api/v1/me`, `PATCH /api/v1/me/phone-number`).

### C. Ma trận tình trạng BE trên `roadguard-b6-local` (xác minh HTTP trực tiếp)

| Nhóm endpoint | Trạng thái trên `roadguard-b6-local` | Quy tắc xử lý bắt buộc |
| --- | --- | --- |
| `POST /api/v1/auth/android/login`, `GET /api/v1/projects`, `W01 /catalog/defect-types`, `work-package`, `GET /api/v1/reports`, `GET /api/v1/cases`, `W36 /routing-inbox`, `M15`, `M16` (`ETag` expose), `M19`, `M32`, `W33`, `W40` (có `routeId`) | **HTTP 200 (Sẵn sàng smoke đọc)** | Chưa tự suy ra ghi/refresh/lưu phiên/UI đạt cho đến khi chạy kiểm từng nhánh. |
| `M01 /me/crew-tasks`, `W02 /fast-track-policies/current`, `W17 /crew-tasks`, `W24 /repair-packages/submissions`, `W37 /verification-inbox` | **HTTP 503 `service_unavailable`** (thiếu bảng B1–B5 trong DB local) | **Không tự chuyển sang mock khi gặp 503.** Giữ 1 ca `503` thật kiểm giao diện báo lỗi + nút Thử lại (không hiện danh sách trống). Các ca nghiệp vụ live ghi `BLOCKED`, kiểm UI/hợp đồng bằng fixture tách riêng trong test harness. |
| `W08` (điều phối), `W09` (yêu cầu bổ sung) | **Thiếu bảng DB (`ReporterSupplementRequests`, B4 routing/verification)** | `R-05`, `R-06`, `R-07` phụ thuộc sandbox R4 có đủ schema `RC4-BE-B1..B5` + seed. |
| CORS `OPTIONS` (`localhost`/`127.0.0.1` cổng `8081–8083` → API & MinIO) | **HTTP 204** (`M16` expose `ETag`) | Vẫn bắt buộc kiểm `PUT` thật + đọc `ETag` từng part trên browser & Android trên fixture được phép; nếu chưa có fixture/mạng hợp lệ ghi `BLOCKED`. |

---

## 2. Phân quyền sở hữu file tuyệt đối (0 file trùng nhau)

| Chủ sở hữu | Phạm vi tệp ĐƯỢC PHÉP sửa / tạo | Quy tắc bắt buộc |
| --- | --- | --- |
| **Anti (Phase 0 & Tích hợp)** | `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`, `AGENTS.md`, `src/api/client.ts`, `src/api/authApi.ts`, `src/api/profileApi.ts`, `src/api/uploads.ts`, **`src/api/crewOfflineDevice.ts`**, **`src/api/crewOfflineWorkflow.ts`**, **`src/api/crewOfflineJournal.ts`**, **`src/api/crewOfflineProtocol.ts`**, **`src/offline/crewCaptureV3Sync.ts`**, **`src/offline/crewSignedSync.ts`**, `src/offline/database.ts`, `src/offline/encryptedDatabase.ts`, `src/store/auth.ts`, `src/components/map/mapDocumentHtml.ts`, `src/components/map/RoadGuardMapLibre.tsx`, `src/components/map/RoadGuardMapLibre.web.tsx`, `src/components/map/mapWebViewSafety.ts`, `src/constants/routes.ts`, `src/design-tokens.ts`, `tests/e2e/shared/**`, `tests/phase0-*.test.cjs` | Giữ `package.json` & `package-lock.json` nguyên trạng trong Phase 0/0.1/0.2/0.3 (không tự đổi dependency/native config). Chốt commit nền Phase 0.3 trước khi mở 3 vai. Quản lý tích hợp cuối và không tự merge/push. |
| **Subagent 1 · Crew (`8081`)** | `app/(crew)/**`, `src/api/crewTaskR4*.ts`, `src/api/crew*.ts` (**TRỪ `crewOfflineDevice.ts`, `crewOfflineWorkflow.ts`, `crewOfflineJournal.ts`, `crewOfflineProtocol.ts`**), `src/components/crew/**`, `src/hooks/useCrew*.ts`, `src/hooks/useFastTrack*.ts`, `src/hooks/useRepair*.ts`, `tests/e2e/crew-r4/**` | **Không sửa** `crewOfflineDevice.ts`, `crewOfflineWorkflow.ts`, `crewOfflineJournal.ts`, `crewOfflineProtocol.ts`, `crewCaptureV3Sync.ts`, `crewSignedSync.ts`, `profileApi.ts`, `RoadGuardMapLibre.*`, `mapDocumentHtml.ts`, `auth*`, `database*`, hay file của Reporter/Drone. Giữ nguyên guard 24h của luồng P1 cũ (`CrewOfflineFieldTask.tsx:404`), chỉ bỏ trần 24h ở luồng R4 mới; dùng `prepareCrewR4DeviceEnrollment` / `saveCrewR4BundleSource` (`crewOfflineDevice.ts`) và `prepareSignedCrewCaptureBatch` / `sendSignedCrewCaptureBatch` (`crewCaptureV3Sync.ts`) sau khi Phase 0.3 được duyệt. |
| **Subagent 2 · Reporter (`8082`)** | `app/(reporter)/**`, `src/api/reporter*.ts`, `src/components/reporter/**`, `src/store/reporter*.ts`, `tests/e2e/reporter-r4/**` | **Không sửa** file dùng chung hay file Crew/Drone. Giữ `app/(reporter)/feedback.tsx` chưa khả dụng (`BE_CONTRACT_GAP`). Giữ tạm giới hạn 2 ảnh cũ nếu chưa có quyết định thay đổi, ghi rõ khi rà `M11/M14`. Không áp luật 3–5 ảnh Crew cho Reporter. |
| **Subagent 3 · Drone (`8083`)** | `app/(drone)/**`, `src/api/drone*.ts`, `src/api/operator*.ts`, `src/components/drone/**`, `src/hooks/useOperator*.ts`, `tests/e2e/drone-b6/**` | **Không sửa** file dùng chung hay file Crew/Reporter. Gỡ import chéo `CrewMotion` khỏi `app/(drone)/log.tsx`. Giữ chặn `TELEMETRY` của luồng cũ ngoài B6; chỉ mở `TELEMETRY` với `targetId = M16.uploadTargetId` cho B6. |

> **Chiến lược Git:** Lập kế hoạch & làm Phase 0 trong checkout `anh-new`. Khi trưởng nhóm duyệt mở Bước 2, tách **3 worktree riêng từ cùng SHA nền Phase 0** (ưu tiên ổ `D:` nếu đủ dung lượng và được cấp phép); nếu chưa cấp phép worktree thì chạy tuần tự trên 1 checkout và chỉ Anti quản lý index/commit. Ba subagent không tự merge hoặc push.

---

## 3. Quy chuẩn UI, Bản đồ, Phiên Web & Cấm Hard-code

1. **Bản đồ (Phase 0):** Giữ nguyên nguồn tile hiện tại `https://mt1.google.com` và CSP giới hạn host trong `RoadGuardMapLibre.tsx` (không đổi nhà cung cấp và không nới CSP trong Phase 0). Nếu tile lỗi, hiển thị thông tin dự phòng (tọa độ / lý trình / danh sách chặng) và ghi rõ. Dùng chung 1 giao diện props giữa Android WebView và Web (`RoadGuardMapLibre.web.tsx`):
   - **Reporter:** chỉ vị trí người dùng / điểm phản ánh `evidence[0]` + vòng sai số (`0–60 m`), **tuyệt đối không truyền/vẽ tuyến dự án**.
   - **Crew:** tuyến/điểm nhiệm vụ + vòng so ảnh NORMAL (`60 m` / `120 m`).
   - **Drone:** **đúng 2 `LineString` mở** (dịch `widthM / 2`, không fill, không đóng vòng, không bịt đầu), nổi khoảng chọn `[fromM, toM]`, đoạn thiếu độ phủ, dẫn đường tim tại `fromM` (không điểm tiếp cận).
2. **Phiên Web & Offline:** Giữ token trong RAM tab Web (không ghi token vào `localStorage`, `sessionStorage`, file Playwright hay log). Reload → đăng nhập lại (`auth.ts:128–141, 255–271`). Giữ `SecureStore` & SQLCipher native. **Không thay toàn bộ SQLite bằng RAM giả**, không tạo biên nhận giả, không gửi lệnh cần journal bền vững khi chưa lưu được.
3. **Hồ sơ 3 vai:** Dùng chung 1 adapter `src/api/profileApi.ts` (`GET/PATCH /api/v1/me` cho `displayName`, `GET/PATCH /api/v1/me/phone-number` cho `phoneNumber`, kèm `If-Match` & `Idempotency-Key`; sau khi lưu 1 trường bắt buộc `GET` lại phiên bản trước khi lưu trường thứ 2; xử lý lưu một phần, `412`, `428`). Ẩn `Mã người dùng` (UUID) trong Sửa hồ sơ cả 3 vai.
4. **Cấm 100% hard-code / preview artifacts trong `app/` và `src/`:** Không chuỗi `"Bản mẫu"`, không `#scenarios-btn`, không dropdown mô phỏng GPS, không nút `Thử lỗi 409/412`, không dữ liệu địa danh/nhiệm vụ giả làm fallback runtime.

---

## 4. Đối chiếu đầy đủ 45 Mã Hợp Đồng (`test-cases.json`) ↔ 27 Ca E2E

Tổng **45/45 mã hợp đồng** (Crew **36** · Reporter **5** · Drone **4**), mỗi mã xuất hiện đúng 1 lần ở vai trò chịu trách nhiệm chính (trạng thái nền trong `test-cases.json`: `SPEC_ONLY_NOT_EXECUTED`):

### A. Crew — 36 mã hợp đồng (`C-01..C-10`, `C-05b`)
`A01 A06 A07 A08 A09 A10 A13 A14 A15 A17 A18 A19 A20 A21 A22 A23 A24 A25 A26 A27 A28 A29 A30 A31 A32 A34 A35 A37 A38 A39 A40 A45 A48 H-M01 H-M02 H-M04`

| Ca E2E | Mã hợp đồng ánh xạ | Tiêu chí bắt buộc (theo `REVIEW-ANTI-MOBILE-R4.md` §4) |
| --- | --- | --- |
| `C-01` (`a/b`) | — (Auth/UI/503) | Login Android thật (`/auth/android/login`), chặn PM/Sup, reload/đổi tài khoản không rò cache, ẩn UUID Sửa hồ sơ; `M01` gặp `503` hiện lỗi + Thử lại (không hiện danh sách trống). |
| `C-02` (`a/b`), `C-03` (`a/b`) | `A01, A14, A17, A40, A45` (5) | Thiếu 1/6 mã chặn giao; ghim V1 khi phát hành V2; A chưa nhận vs A từ chối `M04`; `W21` 1/1 lượt (B chỉ Nhận, chặn lượt 2 & ghi từ phân công thu hồi); tranh chấp A nhận cùng lúc PM đổi B chỉ 1 phân công được ghi; `M03` online-only, mất phản hồi đọc `M02`; `M05?assignmentId=…` + `M06` kiểm hash SHA-256 thật, ảnh PM tách khỏi ảnh Crew. |
| `C-04` (`a/b`) | `A07, A23, A24, A27` (4) | 2 chuyến SURVEY riêng: 0 lỗi (`M09 []`, `zeroFindings=true`) vs có lỗi (2/3/5/6 ảnh, dừng 5, thay ảnh mờ trước chốt, chặn ảnh trùng, nhiều lỗi độc lập, khóa tuyến 2 chiều, quá hạn chưa nộp vẫn giữ tuyến). |
| `C-05`, `C-05b` | `A08, A21, A39, H-M02` (4) | `FIELD` có `verificationTargets` thật (`NO_DEFECT` đúng R17; xác minh nguồn Crew không có Reporter), `M07` gửi `outcome` (không trộn `round`); `C-05b` MEASURE độc lập + lỗi mới trong tuyến (chỉ lỗi đạt Fast Track được sửa ngay). |
| `C-06` | `A09, A13, A25, A26, A30` (5) | Ổ gà mm → `BigInt` 9 chữ số thập phân chỉ đọc (`300×200×30 → "0.001800000"`); nứt không bắt m³, biên `2,99 / 3,00 mm`; đạt 4 ngưỡng + checklist + chính sách ghim + bảo hành + cửa sổ (không trần 24h ở R4); dùng lại bộ trước đúng lần đi; 3–5 ảnh trước có GPS `0–60 m`, 3–5 ảnh sau không GPS; mốc giờ lấy `max(capturedAt)` đã ký; PM hậu kiểm `W22/W23` (`TO_NORMAL`). |
| `C-07` | `A06, A31, A32, H-M04` (4) | `W27` 1 dòng `RETURN` trả cả kế hoạch → trình lại → `W28` giao 1 Crew toàn gói; ảnh sau NORMAL giữ `defectId`, kiểm vòng `60 m` / `>60–120 m` (cảnh báo) / `>120 m` (nháp, khóa nộp) tách biệt với `accuracyMeters`; ảnh khác lần không dùng lại; từng bộ 3–5; ACK muộn. |
| `C-08` | `A15, A34, A37, H-M01` (4) | Trước `M10` PM chưa chấm; `M08` hết cả `pendingDefectIds` & `pendingVerificationTargetIds`; `W30` giữ D1 đạt, D2 `REWORK` (2 bộ mới), D3 `VERIFY_AGAIN` (`round` + `verificationTargetId`, không `outcome`, 3–5 ảnh hiện trạng); tải `M05` vòng mới không gọi `M03`; `M10` chỉ gửi `[D2, D3]` (loại D1 kế thừa & D4 FT phát sinh). |
| `C-09` | `A18, A19, A20, A28, A29, A35` (6) | Fixture giờ BE (không chỉnh giờ máy), tách giờ làm / giờ gửi / giờ BE nhận; trễ & hết bảo hành sau giao vẫn nhận & cho làm lại (không cấp FT mới ngoài hạn); khóa tuyến giữ tới `W31`; kiểm lại `M13` Reporter. |
| `C-10` | `A10, A22, A38, A48` (4) | Mất mạng trước gửi, mất response sau BE ghi, tắt mở app; journal trước POST; đối soát `M08(assignmentId, round, batchId)` ánh xạ `clientResultId→resultId` & `localDefectId→defectId`; replay giữ key+body; tách dòng `RETRY` sang batch mới; chặn ảnh mới sau chốt; chuỗi ký v3 `CREW_TASK_CAPTURE` (không trộn `FIELD_ACCEPT`); bản đồ đường phố/vệ tinh + fallback. |

*Kiểm đếm Crew: 5 + 4 + 4 + 5 + 4 + 4 + 6 + 4 = **36 mã** (khớp 100%).*

### B. Reporter — 5 mã hợp đồng (`R-01..R-08`)
`A11 A16 A33 A43 H-M03` (cùng 4 `designChecks`: `M11-FIRST`, `M11-NEW`, `M14-PIN`, `B4-REPORT`)

| Ca E2E | Mã hợp đồng ánh xạ | Tiêu chí bắt buộc (theo `REVIEW-ANTI-MOBILE-R4.md` §5) |
| --- | --- | --- |
| `R-01` (`a/b`) | — (Auth/Map/Profile) | Login Android; màn gửi có vị trí, vòng sai số, định vị lại, trạng thái từ chối quyền, đổi nền; **không vẽ tuyến dự án**; ẩn UUID Sửa hồ sơ. |
| `R-02` (`a/b`), `R-03` (`a/b`), `R-06` (`a/b`) | `A43` (1) | `M20–M24` (tách `uploadId`/`fileId`/`fileVersion`, PUT không Bearer/Cookie, ảnh 2 xong trước vẫn giữ thứ tự chụp, chờ `VERIFIED`, không áp 3–5 ảnh Crew); `M11` ảnh đầu `CAPTURE 0–60 m` (test `60`, `60.0001`, âm, thiếu, `EXIF`, `MANUAL`); `W07`/`W08` (trong/ngoài 60 m, quá đầu/cuối tuyến, `roadSectionVersionId` ≠ `routeId` Crew; sau `W08` `M12→ASSIGNED` & `M14→409`). |
| `R-04` (`a/b`) | `H-M03` (1) | Cùng khóa+body trả cùng `reportId`; đổi thứ tự 2 ảnh hợp lệ cùng khóa → `409`; *"Thêm lỗi"* tạo nháp+khóa+`reportId` độc lập; công bố chọn lọc bằng PM `W45`. |
| `R-05` (`a/b`) | `A11` (1) | `W36→W07→W09`; `M13` hiện `supplementRequest` ngay (không chờ `W45`); `M12` ETag; `M14` ảnh đầu `CAPTURE 0–60 m` mới trên cùng `reportId`; `412` tải lại `M12/M13` kiểm lại trước khi retry (không lặp vô hạn). |
| `R-07` (`a/b`) | `A16, A33` (2) | `W37→W19/W20 FIELD→nguồn Crew→W10→W14/W15→W11→W46→W45→M13` (hoặc fixture có sẵn nguồn); 2 Report cùng Case công bố riêng từng Report; 1 lỗi nhiều báo cáo & 2 lỗi tách nhau; R2 đọc R1 bị từ chối `403/404`. |
| `R-08` (`a/b/c`) | — (UI/Offline/Gap) | Timeline lấy từ `M12/M13`, nháp qua restart, bản đồ, offline, `503` báo lỗi+thử lại; `feedback.tsx` giữ nguyên trạng thái chưa mở (`BE_CONTRACT_GAP`, không chấm sao giả). |

*Kiểm đếm Reporter: 1 + 1 + 1 + 2 = **5 mã** (khớp 100%).*

### C. Drone Operator — 4 mã hợp đồng (`D-01..D-09`)
`A12 A46 A49 H-M05`

**Bộ mẫu B6 dài 22 m trên `roadguard-b6-local` (2 bảng độc lập — không ghép theo chỉ số mảng):**

| Đoạn hình học | Lý trình (m) | Dài (m) | Bề rộng `widthM` (m) | Dịch mỗi mép (m) |
| --- | --- | ---: | ---: | ---: |
| 1 | 0–3 | 3 | 5 | 2,5 |
| 2 | 3–7 | 4 | 7 | 3,5 |
| 3 | 7–12 | 5 | 6 | 3 |
| 4 | 12–22 | 10 | 8 | 4 |

| Chặng (`stripId: "A"`) | Lý trình (m) | Video (`Clip-100m`) | Telemetry (`Mobile-SRT`) |
| --- | --- | --- | --- |
| L1 | 0–10 | `KD-V-01-DJI_0166.mp4` | `KD-V-01-DJI_0166-11.srt` |
| L2 | 10–15 | `KD-V-02-DJI_0166.mp4` | `KD-V-02-DJI_0166-6.srt` |
| L3 | 15–19 | `KD-V-03-DJI_0166.mp4` | `KD-V-03-DJI_0166-5.srt` |
| L4 | 19–22 | `KD-V-04-DJI_0166.mp4` | `KD-V-04-DJI_0166-4.srt` |

| Ca E2E | Mã hợp đồng ánh xạ | Tiêu chí bắt buộc (theo `REVIEW-ANTI-MOBILE-R4.md` §6 & `ANTI-R4-PHASE0-REVIEW.md`) |
| --- | --- | --- |
| `D-01`, `D-02`, `D-04`, `D-05` | `A46, A49` (2) | `M15→M16` đọc `ETag`, `uploadTargetId`, `geometryVersion`, `sections`, `legs`, `clips`, `supplements` (seed `f22c7056...` chỉ đọc); driver PM `W39/W40(routeId,OPERATOR)/W32/W38` tạo 2 mission riêng chạy tuần tự cho `M17 ACCEPT` (`M32` động) & `M17 DECLINE` (có lý do), kiểm lại sau đăng nhập lại; `M25–M29` (`SURVEY_VIDEO`/`TELEMETRY`, `targetId=M16.uploadTargetId`, PUT không token, retry 1 part); `M18` từng chặng (`202` = đang kiểm tra), `M19` chỉ đọc `{missionId, legs, missingIntervals, complete}`, PM kiểm `22 m` & từng đoạn ở `W33`. |
| `D-03` (`a/b/c`) | `H-M05` (1) | `D-03a`: 22 m live (bề rộng `5/7/6/8 m`, dịch `2,5/3,5/3/4 m`, L1 cắt qua 3 đoạn); `D-03b`: unit/UI test **tách riêng** tuyến 9 km `H-M05` (`3/4/5 m`, dịch `1,5/2/2,5 m`, chặng 2 `3000–6000 m`); **đúng 2 `LineString` mở**, không fill/đóng vòng/bịt đầu; `D-03c`: dẫn đường Google Maps tới điểm nội suy trên tim tại `fromM`, không có điểm tiếp cận. |
| `D-06` (`a/b/c1/c2`) | `A12` (1) | `D-06a`: `412` tải lại `M16`; `D-06b`: timeout `UNKNOWN_OUTCOME` đối soát `M16/M19` & replay giữ khóa+body; **`D-06c1` (`GPS_GAP`):** fixture `gap` trên L3 → `W34` → `M16` trả `REPLACE_TELEMETRY`, tải SRT mới giữ `videoFileId` cũ & `replacesClipId`, giữ nguyên 3 chặng còn lại; **`D-06c2` (thiếu `16–17 m`):** fixture `missing` trên L3 → `M19` báo khoảng thiếu → `W34` tạo chặng con `16–17 m` (`parentLegId`), nộp clip đúng chặng con, kiểm lại độ phủ không phải bay lại cả 22 m. |
| `D-07`, `D-08`, `D-09` | — (PM Confirm / UI Fallback / AI Smoke) | `D-07`: PM `W33` → xem clip `GET /files/{id}/content` → `confirmDroneStrips` đúng `reviewIds` + ETag mới (GPS đủ ≠ bề rộng đủ); `D-08`: 2 chuyến trùng tên chọn theo `missionId`/`legId`, tắt WebGL/lỗi tile vẫn đọc đủ lý trình/chặng/thiếu độ phủ; `D-09`: tách smoke AI Survey V2 của PM (`42` detections, `12` frames) khỏi B6 (`W33 aiState=NOT_CONNECTED`, `M19` không có `aiState`). |

*Kiểm đếm Drone: 2 + 1 + 1 = **4 mã** (khớp 100%). Tổng 3 vai: **36 + 5 + 4 = 45/45 mã hợp đồng**.*

---

## 5. Mẫu bảng bàn giao bắt buộc (cho Codex review)

| Ca / Nhánh | Mã hợp đồng | Commit & `runId` | Nền tảng (`Web` / `HTTP` / `Android`) | Nguồn (`LIVE` / `MOCK`) | Kết quả (`PASS` / `FAIL` / `BLOCKED` / `NOT_RUN`) | Mong đợi / Thực tế | Bằng chứng đã che bí mật | Việc còn lại |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ví dụ `C-01b` | — | `<sha>` / `run-01` | `Web + HTTP` | `LIVE` | `PASS` | `M01` 503 hiện lỗi + nút Thử lại | screenshot + log đã che | Chờ sandbox R4 cho `C-02..C-10` |

---

## 6. Ba Prompt Thay Thế Chính Thức (Chỉ chạy SAU KHI Phase 0 được Codex & Trưởng nhóm duyệt)

> Các prompt dưới đây thay thế hoàn toàn bản `c55802b`. Mỗi subagent nhận đúng `PHASE0_SHA` đã duyệt, chỉ sửa allowlist của mình, KHÔNG tự merge/push, KHÔNG tự đổi `package.json`/file dùng chung, KHÔNG in mật khẩu ra terminal, KHÔNG tự đổi `503` thành mock.

### Prompt thay thế — Subagent 1 · CREW (`REPAIR_CREW`)
```text
Bạn là subagent triển khai **CREW (`REPAIR_CREW`)** xuất phát từ commit nền Phase 0 (`<PHASE0_SHA>`).
Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`, `D:\RoadGuard-Bo-Test\REVIEW-ANTI-MOBILE-R4.md` (§4, §7), `D:\RoadGuard-Bo-Test\ANTI-R4-PHASE0-REVIEW.md`, và `docs/roadguard/r4/MOBILE/`.

- **Allowlist ĐƯỢC PHÉP sửa/tạo:** `app/(crew)/**`, `src/api/crewTaskR4*.ts`, `src/api/crew*.ts` (**CẤM sửa `crewOfflineDevice.ts`, `crewOfflineWorkflow.ts`, `crewOfflineJournal.ts`, `crewOfflineProtocol.ts`**), `src/components/crew/**`, `src/hooks/useCrew*.ts`, `src/hooks/useFastTrack*.ts`, `src/hooks/useRepair*.ts`, `tests/e2e/crew-r4/**`.
- **CẤM sửa file dùng chung** (thuộc Anti): `crewOfflineDevice.ts`, `crewOfflineWorkflow.ts`, `crewOfflineJournal.ts`, `crewOfflineProtocol.ts`, `crewCaptureV3Sync.ts`, `crewSignedSync.ts`, `profileApi.ts`, `mapDocumentHtml.ts`, `RoadGuardMapLibre.*`, `auth*`, `client.ts`, `uploads.ts`, `database*`, `routes.ts`, `design-tokens.ts`, `package.json`, `tests/e2e/shared/**`, và file Reporter/Drone. Thiếu gì báo Anti kèm file/lý do/ca bị chặn.
- **Quy tắc nghiệp vụ & dữ liệu:** Dự án Đường số 2 (`72f84201-c001-4000-8000-000000000002`), cổng Expo Web `8081`. Không xóa guard 24h của luồng P1 cũ (`CrewOfflineFieldTask.tsx:404`); chỉ áp dụng luật R4 cho `crewTaskR4*` (`3–5` ảnh/bộ, `BigInt` 9 chữ số thập phân `volumeM3`, `M07` tách `FIELD`/`NORMAL`, `M08`/`M10` `requiredResultIds`, dùng `profileApi` chung & ẩn UUID). Giữ lỗi `503` thật thành ca `C-01b`; chạy fixture tách riêng cho 36 mã hợp đồng (`A01..H-M04`) khi sandbox chưa có schema B1–B5; ghi Android là `NOT_RUN` nếu chưa có thiết bị. Không tự merge/push, không in mật khẩu/token/signed URL.
- **Bàn giao:** `npm run typecheck`, unit/regression Crew, Playwright `C-01..C-10` + `C-05b`, bảng ma trận đủ 36 mã + nhánh phụ (`Web/HTTP/Android` × `LIVE/MOCK` × `PASS/FAIL/BLOCKED/NOT_RUN`) và `git status --short` + diff theo đường dẫn.
```

### Prompt thay thế — Subagent 2 · REPORTER (`REPORTER`)
```text
Bạn là subagent triển khai **REPORTER (`REPORTER`)** xuất phát từ commit nền Phase 0 (`<PHASE0_SHA>`).
Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`, `D:\RoadGuard-Bo-Test\REVIEW-ANTI-MOBILE-R4.md` (§5, §7), `D:\RoadGuard-Bo-Test\ANTI-R4-PHASE0-REVIEW.md`, và `docs/roadguard/r4/MOBILE/`.

- **Allowlist ĐƯỢC PHÉP sửa/tạo:** `app/(reporter)/**`, `src/api/reporter*.ts`, `src/components/reporter/**`, `src/store/reporter*.ts`, `tests/e2e/reporter-r4/**`.
- **CẤM sửa file dùng chung** (thuộc Anti) hay file Crew/Drone. Thiếu gì báo Anti kèm file/lý do/ca bị chặn.
- **Quy tắc nghiệp vụ & dữ liệu:** Dự án Đường Kênh Đông (`72f84201-c001-4000-8000-000000000001`), cổng Expo Web `8082`. Triển khai `M13` (yêu cầu bổ sung `supplementRequest` từ `W09` hiển thị ngay qua `M13`, không chờ `W45`; `W45` chỉ kiểm soát tiến độ sửa chữa công khai), kiểm `M11` (`evidence[0]` `CAPTURE 0–60 m`, giữ thứ tự chụp; không áp luật 3–5 ảnh Crew; giữ tạm giới hạn 2 ảnh cũ nếu chưa có quyết định đổi và ghi rõ), `M12` (`UNASSIGNED|ASSIGNED` + ETag), `M14` (`W09` dùng ảnh `CAPTURE 0–60 m` mới + `If-Match`, `412` reload `M12/M13`, `409` sau `W08`). Bản đồ Reporter chỉ vị trí & vòng sai số (không truyền tuyến dự án). Giữ `app/(reporter)/feedback.tsx` chưa khả dụng (`BE_CONTRACT_GAP`). Dùng `profileApi` chung & ẩn UUID. Tách `LIVE` (đọc/upload/tạo) khỏi `BLOCKED` (`W08/W09/W37/W45` thiếu bảng DB) và fixture cô lập cho 5 mã (`A11, A16, A33, A43, H-M03`). Không tự merge/push, không in mật khẩu/token/signed URL.
- **Bàn giao:** `npm run typecheck`, unit/regression Reporter, Playwright `R-01..R-08`, bảng ma trận đủ 5 mã + nhánh phụ (`Web/HTTP/Android` × `LIVE/MOCK` × `PASS/FAIL/BLOCKED/NOT_RUN`) và `git status --short` + diff theo đường dẫn.
```

### Prompt thay thế — Subagent 3 · DRONE OPERATOR (`DRONE_OPERATOR`)
```text
Bạn là subagent triển khai **DRONE OPERATOR (`DRONE_OPERATOR`)** xuất phát từ commit nền Phase 0 (`<PHASE0_SHA>`).
Đọc `AGENTS.md`, `skills/DESIGN.md` (§1A–1C), `.agents/rules/mobile-ui.md`, `docs/superpowers/specs/2026-12-14-mobile-r4-live-api-e2e-spec.md`, `D:\RoadGuard-Bo-Test\REVIEW-ANTI-MOBILE-R4.md` (§6, §7), `D:\RoadGuard-Bo-Test\ANTI-R4-PHASE0-REVIEW.md`, `D:\RoadGuard-Bo-Test\B6-local-results\README.md`, và `docs/roadguard/r4/MOBILE/`.

- **Allowlist ĐƯỢC PHÉP sửa/tạo:** `app/(drone)/**`, `src/api/drone*.ts`, `src/api/operator*.ts`, `src/components/drone/**`, `src/hooks/useOperator*.ts`, `tests/e2e/drone-b6/**`.
- **CẤM sửa file dùng chung** (thuộc Anti) hay file Crew/Reporter. Gỡ import `CrewMotion` khỏi `app/(drone)/log.tsx`. Thiếu gì báo Anti kèm file/lý do/ca bị chặn.
- **Quy tắc nghiệp vụ & dữ liệu:** Dự án B6 (`6aa0c5d5-bc32-5ba5-b5db-366760cad63f`), tuyến `e44db559-4149-5258-9b2b-467c0c284e3a`, cổng Expo Web `8083`. Seed mission `f22c7056-...` chỉ đọc; tạo mission thử độc lập bằng `W32` sau khi lấy operator hợp lệ qua `W40(routeId, OPERATOR)`. Đúng hình học 22 m (đoạn dài `3/4/5/10 m`, rộng `widthM = 5/7/6/8 m`, dịch `2,5/3,5/3/4 m`; 4 chặng L1 `0–10`, L2 `10–15`, L3 `15–19`, L4 `19–22` ghép `KD-V-01..04` + `Mobile-SRT`) và tách riêng unit/UI test 9 km `H-M05` (`3/4/5 m`). Gỡ toàn bộ UI **Điểm tiếp cận (`accessPoint`)**; dẫn đường tim `fromM` chỉ UI. Dùng `targetId = M16.uploadTargetId` (giữ chặn telemetry cho luồng cũ ngoài B6). Kiểm `M19` (`{missionId, legs, missingIntervals, complete}`) tách biệt với `W33` của PM (`aiState=NOT_CONNECTED`, `roadCoveredM`, `roadWidthCoveredM`, `pendingStripReviews`). Tách đủ 2 ca `D-06` (`GPS_GAP` → `REPLACE_TELEMETRY` giữ `videoFileId` cũ; thiếu `16–17 m` → chặng con `parentLegId`). Dùng `profileApi` chung & ẩn UUID. Tách `D-09` smoke AI Survey V2 (PM only) khỏi B6. Không tự merge/push, không in mật khẩu/token/signed URL.
- **Bàn giao:** `npm run typecheck`, unit/regression Drone (`A12, A46, A49, H-M05`), Playwright `D-01..D-09`, bảng ma trận đủ 4 mã + nhánh phụ (`Web/HTTP/Android` × `LIVE/MOCK` × `PASS/FAIL/BLOCKED/NOT_RUN`) và `git status --short` + diff theo đường dẫn.
```
