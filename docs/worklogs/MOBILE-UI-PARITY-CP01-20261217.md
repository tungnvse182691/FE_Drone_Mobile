# ROADGUARD MOBILE — UI PARITY AUDIT (CP01)

- **Mã tác vụ:** `ROADGUARD-MOBILE-UI-PARITY-CP01`
- **Chế độ thực hiện:** `AUDIT_READ_ONLY` (chỉ đọc source, Git, tài liệu và bằng chứng hiện có; không sửa code/test/config/BE, không thao tác thiết bị, không chạy HTTP mutation)
- **Ngày lập báo cáo:** `2026-12-17`
- **Thứ tự ưu tiên đối chiếu (theo quyết định bổ sung của Owner):**
  1. `OWNER_APPROVED` — UI trên `integration/r4` đã được Owner duyệt (bắt buộc giữ nguyên giao diện, **không** đưa vào `RESTORE`).
  2. UI nguyên bản của nhóm trưởng trên `origin/anh-new`.
  3. `ADAPTED` — Điều chỉnh bắt buộc theo contract BE hoặc bản sửa lỗi hợp lệ trên `integration/r4`.
  4. `NEW_BE` — UI/chức năng mới theo contract BE hiện hành.

---

## 1. Baseline Git, SHA, Working Tree & Tài liệu Drive

### 1.1. Bảng chốt SHA thực tế

| Thành phần | Đường dẫn / Nguồn | SHA / Phiên bản thực tế | So với baseline trong đề bài |
| :--- | :--- | :--- | :--- |
| **FE `integration/r4` (HEAD)** | `D:\Do_AN_Drone\FE_AppMobile` | `73f680504c4ef92ce3d36c6a3ec3000c494c8ec5` | Khớp `73f6805` |
| **FE `origin/anh-new`** | `origin/anh-new` (`FE_Drone_Mobile`) | `2b31f5eeae41f61b316e2b83da43b598174edd04` | Khớp `2b31f5e` |
| **BE Local (`develop`)** | `D:\Do_AN_Drone\RoadGuardSystem-develop` | `be3e32238db585e400add56a31eda472438b738f` | **DELTA** so với BE QA live `54bf8afa70e4680884025bd7ee7fb25a3d31d63b` |
| **BE QA Live & Drive `news.md`** | Drive News (`1qP5f1YgUcNiEwSPEnyoJiHbEWskfwcL-`) | `17/12/2026 22:16 UTC+7 · PM29 · 54bf8afa` | Khớp mốc `54bf8afa` |
| **Contract gốc** | `D:\Do_AN_Drone\New_15_12\ROADGUARD-WEB-MOBILE-DOT-06-IMPLEMENT` | Dot 06 / PM11 / PM13 / B08-B09 / B6.1 | Đã đối chiếu |

> **Lưu ý về delta BE:** Repo BE local hiện đang dừng ở `be3e3223` (chưa kéo lên `54bf8afa` / PM29 trên QA live). Mọi nội dung liên quan mã lỗi `ProblemDetails` mới hoặc trường DTO mới từ `54bf8afa` chưa có trong local BE đều được đánh dấu rõ ràng ở mục `UNKNOWN` (`S11`) và không tự suy diễn.

### 1.2. Trạng thái Working Tree FE (`git status --short --branch`)

- Nhánh hiện hành: `integration/r4`
- **Tracked files đã sửa:** `0`
- **Staged files:** `0`
- **Untracked files được bảo toàn nguyên trạng (8 mục trước khi tạo báo cáo CP01):**
  1. `START-ROADGUARD-SAMSUNG.ps1`
  2. `docs/worklogs/CREW-CONTRACT-SCOPE-AUDIT-20261213.md`
  3. `docs/worklogs/CREW-TASK-OPEN-PERFORMANCE-AUDIT-20261213.md`
  4. `docs/worklogs/GROUP1-OFFLINE-HANDOFF-20261125.md`
  5. `docs/worklogs/OFFLINE-HANDOFF-FULL-20261125.md`
  6. `docs/worklogs/OPERATOR-CONTRACT-SCOPE-AUDIT-20261212.md`
  7. `docs/worklogs/OPERATOR-UPLOAD-NETWORK-BENCHMARK-20261213.md`
  8. `docs/worklogs/REPORTER-CONTRACT-SCOPE-AUDIT-20261213.md`

---

## 2. Đối chiếu 7 Commit `OWNER_APPROVED` & Commit `e6d5951`

Kiểm tra trực tiếp `git show --stat` và diff từng commit để tách bạch chính xác phần UI đã được Owner duyệt khỏi các phần logic/contract đi kèm:

| Commit | Files chạm thực tế | Phạm vi UI `OWNER_APPROVED` (bắt buộc giữ) | Ghi chú nghiệp vụ / kỹ thuật |
| :--- | :--- | :--- | :--- |
| `31cbc48` | `app/(crew)/home.tsx`, `src/components/OverviewRoadImage.tsx` | Ảnh nền đường bộ (`OverviewRoadImage`) & thẻ tổng quan **Tiến độ hôm nay** trên Home Crew. | Không ảnh hưởng API M01; cần giữ tỷ lệ tiến độ thật `progressDone/progressTotal`. |
| `adb624b` | `app/(crew)/home.tsx`, `app/(drone)/home.tsx`, `app/(reporter)/home.tsx`, `src/components/OverviewRoadImage.tsx` | Thống nhất ảnh nền + lớp phủ + thẻ **Tiến độ hôm nay** + thanh tiến độ đầu trang Home cho cả 3 vai trò Crew, Operator, Reporter. | Giữ `homeOverviewStyles`, hỗ trợ dark mode và `fontScale`. |
| `e0e6fd7` | `app/(auth)/index.tsx`, `app/(crew)/profile.tsx`, `app/(reporter)/profile.tsx`, `src/components/drone/DroneR4Art.tsx`, `src/components/login/CinematicLoginField.tsx`, `assets/{crew,drone,reporter}/r4-profile-cover.jpg` | Ảnh bìa Profile mới (`r4-profile-cover.jpg`) cho 3 vai trò; giao diện Login hiện tại & `CinematicLoginField` co giãn theo `fontScale`. | Không đưa Login hay ảnh bìa Profile vào `RESTORE`. |
| `1830963` | `app/(reporter)/account.tsx`, `app/(reporter)/profile.tsx`, `src/components/reporter/ReporterR4Art.tsx` | Bố cục thẻ định danh + avatar nổi (`marginTop: -28`) + nút **Xem hồ sơ phản ánh** dạng pill full-width ở `account.tsx`; dùng `r4-profile-cover.jpg`. | `ReporterOverviewArt()` trong `ReporterR4Art.tsx` trở thành dead code P3. |
| `1d0489f` | `app/(drone)/profile.tsx` | Căn lề nút **Sửa hồ sơ** trên Profile Operator (`marginTop: spacing.sm + spacing.xs, marginEnd: spacing.xs`). | Phần còn lại của `profile.tsx` khớp `anh-new`. |
| `3a4dfe0` | `app/(crew)/profile.tsx` | Căn lề nút **Sửa hồ sơ** trên Profile Crew (`marginTop: spacing.sm, marginEnd: spacing.xs`). | Giữ nguyên số liệu thống kê từ inbox thật. |
| `ab8735e` | `app/_layout.tsx` | Bỏ khung hộp `logoBacking` và cố định kích thước logo khôi phục phiên `96×96`. | Không ảnh hưởng logic khôi phục phiên hay `LocalSavedDrafts`. |
| `e6d5951` *(không thuộc 7 commit duyệt UI)* | `app/(crew)/*` (xóa 10 route legacy, viết lại `wo-detail.tsx`, `sync.tsx`, `tasks.tsx`, `home.tsx`), `src/components/crew/*` | Không gắn `OWNER_APPROVED` mặc định; phân tách từng phần thành `ADAPTED`, `LEGACY` và `NEED_OWNER_REVIEW` (chi tiết ở Bảng 4.1). | Xóa `receiving.tsx` (không còn caller gãy), làm mồ côi `CrewRepairFacts` / `CrewSafety*` / `CrewReviewRequest` và bỏ nút `"Mở hồ sơ"` ở `CrewLocalDraftPanel`. |

*(Ghi chú thêm: CP-1 Operator Sync `a2a9e64` đã được Owner nghiệm thu trước đó; Upload 4 thẻ + timeline 4 bước `c782eb4` + `73f6805` đã khôi phục đúng mẫu `anh-new` theo yêu cầu Owner.)*

---

## 3. Danh sách toàn bộ màn hình (`app/`)

- **Hiện hành trên `integration/r4@73f6805`:** **34 file route** (2 root + 5 Auth + 9 Crew + 8 Operator + 10 Reporter).
- **Trên `origin/anh-new@2b31f5e`:** **48 file route** (chênh **14 file legacy đã xóa**: 10 Crew, 3 Operator, 1 Reporter).

| Vai trò | Route hiện hành trên `integration/r4@73f6805` | Route đã xóa so với `origin/anh-new@2b31f5e` |
| :--- | :--- | :--- |
| **Root (2)** | `app/index.tsx`, `app/_layout.tsx` | *(không có)* |
| **Auth (5)** | `app/(auth)/_layout.tsx`, `index.tsx`, `force-change-password.tsx`, `register.tsx`, `otp-verify.tsx` | *(không có)* |
| **Crew (9)** | `app/(crew)/_layout.tsx`, `home.tsx`, `tasks.tsx`, `wo-detail.tsx`, `sync.tsx`, `sync-details.tsx`, `task-map.tsx`, `profile.tsx`, `notifications.tsx` | `receiving.tsx`, `field-review.tsx`, `field-discovery.tsx`, `viewfinder.tsx`, `navigation.tsx`, `progress.tsx`, `complete.tsx`, `execution-timeline.tsx`, `repair-correction.tsx`, `report-defect.tsx` (10 file — `e6d5951`) |
| **Operator (8)** | `app/(drone)/_layout.tsx`, `home.tsx`, `requests.tsx`, `request-detail.tsx`, `survey-map.tsx`, `upload.tsx`, `sync.tsx`, `profile.tsx` | `log.tsx`, `request-decline.tsx`, `work-package.tsx` (3 file — `b27fcb0`) |
| **Reporter (10)** | `app/(reporter)/_layout.tsx`, `home.tsx`, `report.tsx`, `track.tsx`, `report-detail.tsx`, `report-supplement.tsx`, `account.tsx`, `profile.tsx`, `feedback.tsx`, `uploads.tsx` | `capture.tsx` (1 file — `e2930ee`) |

---

## 4. Bảng đối chiếu chi tiết theo vai trò và thành phần

> **Quy ước trạng thái kiểm chứng (tách riêng với đánh giá source JSX):**
> - **Android:** Chỉ ghi đã kiểm chứng khi có ảnh chụp thực tế trên **Samsung Galaxy Note20 `SM-N980F` (`RF8N81002TD`, `com.hoanghai.roadguard.dev`)** tại `scratch/note20/`; ngược lại ghi **`NOT_RUN`**.
> - **HTTP:** Chỉ ghi đã kiểm chứng khi đã quan sát request/response thực tế trên QA live; ngược lại ghi **`NOT_RUN`** hoặc **`LOCAL_ONLY`**.

### 4.1. CREW (`app/(crew)/` & `src/components/crew/`) — 20 mục (`C01`–`C20`)

| ID | Màn hình / Component | `anh-new@2b31f5e` | `r4@73f6805` | Phân loại | Android / HTTP | Điểm mất hoặc thay đổi & Commit gốc | Contract BE & Logic R4 bắt buộc giữ | Ưu tiên |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **C01** | `app/(crew)/_layout.tsx` | `L8–L62` | `L8–L49` | `ADAPTED` | Android: `06-crew-home-live.png` · HTTP: `N/A` | Bỏ 10 route prefix legacy, bỏ `useFastTrackP1AutoSync()`, đổi `StatusBar` `auto` → `dark` (`e6d5951`). | Giữ tab bar R4 và ẩn dock khi vào `task-map`. | P3 |
| **C02** | `app/(crew)/home.tsx` *(Hero & card Tiến độ hôm nay)* | `L180–L225`, `L461–L479` | `L184–L228`, `L461–L463` | `OWNER_APPROVED` | Android: `06-crew-home-live.png` · HTTP: M01 PASS | Thay `r4-overview-{dark,light}.png` bằng `OverviewRoadImage` (`terrain-road.png`) & `homeOverviewStyles` (`31cbc48`, `adb624b`). | Giữ giao diện đã duyệt; giữ tỷ lệ thật `progressDone/progressTotal` và bộ lọc hôm nay/quá hạn/chưa hẹn. | P3 |
| **C03** | `app/(crew)/home.tsx` *(Mở việc, lọc kind, week strip)* | `L1–L179`, `L425–L455` | `L1–L183`, `L429–L451` | `ADAPTED` | Android: `06-crew-home-live.png` · HTTP: M01 PASS | Dùng `crewTaskKindPresentation`/`crewTaskScopeLabel`; nút **Nhận việc** (`L300–L316`) mở `CrewReceivingChoices` → `CrewR4TaskWorkflowPanel` sheet (`L431–L433`); `narrowWeek` xét `fontScale > 1` (`e6d5951`, `e75e22b`, `17de6ff`, `79ec8df`). | Giữ luồng nhận việc inline M03/M04 và ánh xạ `rawMode` M01. | P2 |
| **C04** | `app/(crew)/tasks.tsx` *(Danh sách, PM13 search, B08/B09)* | `L1–L890` | `L1–L710` | `ADAPTED` | Android: `07-crew-tasks-live.png`, `08-crew-search-46HZQ.png` · HTTP: M01 + PM13 PASS | Thay `TASK_MODE_FILTERS` bằng `CREW_R4_TASK_KINDS`; thêm `useVietnamMidnightRefresh` (`9317a76`), PM13 `taskCode` & search debounce (`b84f744`); nút **Xem việc chờ nhận** (`L487–L496`) mở modal nhận việc (`e6d5951`, `17de6ff`). | Giữ PM13 server search, phân loại kind R4, refresh 00:00 UTC+07, fail-closed khi M01 lỗi 503. | P2 |
| **C05** | `app/(crew)/tasks.tsx` *(Mở việc offline như `46HZQ` từ tab Tasks)* | `L400–L600` | `L433–L599` | `GAP` | Android: `51-crew-46HZQ-true-offline.png` · HTTP: Offline | `useCrewInbox` gọi M01 online-only, **không có fallback SQLite**: khi cold-start offline (cache React Query trống), tab Tasks hiện `EmptyState` (`L537`), người dùng không mở được `46HZQ` từ tab Tasks mà phải qua tab Đồng bộ (`e6d5951`). | Giữ fail-closed online M01, nhưng cần xem xét hiển thị lối dẫn hoặc danh sách bản lưu cục bộ khi offline. | **P2** |
| **C06** | `app/(crew)/wo-detail.tsx` | `L1–L1037` | `L1–L11` | `ADAPTED` | Android: `09-crew-task-46HZQ-detail.png`, `10-crew-46HZQ-workspace.png` · HTTP: M02/M05/M08 PASS | Thu gọn từ 1.037 dòng legacy xuống wrapper 11 dòng bọc `CrewR4TaskWorkflowPanel` (`projectId`, `taskId`, `recoveryScope`) (`e6d5951`, `e75e22b`). | Giữ remount theo `[projectId, taskId, recoveryScope]` cho deep-link khôi phục. | P2 |
| **C07** | `app/(crew)/sync.tsx` | `L1–L175` | `L1–L370` | `ADAPTED` | Android: `02-crew-sync.png`, `18-crew-sync-live-post-restart.png`, `65-crew-final-restored.png` · HTTP: `LOCAL_ONLY` | Bỏ `CrewOfflinePanel`, dùng R4 stored bundles + work drafts + signed offline journal (`e6d5951`); `acf47c7` (CP-2) đã khôi phục khối tổng quan `Dong-bo.png` + loading SQLCipher. Nhánh `section === 'device'` (`L300–L304`) hiện chỉ là stub 3 dòng. | Giữ SQLite reader không cộng trùng, `recoveryScope` deep-link, giữ dữ liệu qua cold restart và đổi tài khoản. | P2 |
| **C08** | `app/(crew)/sync-details.tsx` | `L1–L13` | `L1–L12` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `LOCAL_ONLY` | Bỏ chuyển tiếp `recordId` khi gỡ `CrewOfflinePanel` (`e6d5951`). | Giữ điều hướng theo `section` (`queue`, `downloads`, `drafts`, `device`, `legacy`). | P3 |
| **C09** | `app/(crew)/task-map.tsx` | `L1–L7` | `L1–L9` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | Bỏ `CrewTaskBoundary`, đọc trực tiếp `projectId`/`id` từ `useLocalSearchParams` (`e6d5951`). | Giữ remount theo `[projectId, taskId]`. | P3 |
| **C10** | `app/(crew)/profile.tsx` | `L1–L420` | `L1–L421` | `OWNER_APPROVED` | Android: `19-crew-profile-live.png` · HTTP: M01 PASS | Đổi ảnh bìa sang `r4-profile-cover.jpg` (`e0e6fd7`); căn lề nút Sửa hồ sơ (`3a4dfe0`). | Giữ giao diện đã duyệt và số liệu inbox thật. | P3 |
| **C11** | `app/(crew)/notifications.tsx` | `L1–L120` | `L1–L127` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | Chuyển `verifyNoticeTask` sang `getCrewTaskDetailR4` + `classifyCrewR4Error` (`assignment_revoked`), invalidate `crew-r4-inbox` (`e6d5951`). | Giữ kiểm tra quyền sở hữu actor/session trước khi mở nhiệm vụ từ thông báo. | P3 |
| **C12** | `app/(crew)/receiving.tsx` + 9 route Crew legacy (`field-review`, `field-discovery`, `viewfinder`, `navigation`, `progress`, `complete`, `execution-timeline`, `repair-correction`, `report-defect`) | 4.259 dòng (10 file) | *(đã xóa)* | `LEGACY` | Android: N/A (verified 0 caller gãy) · HTTP: N/A | Xóa toàn bộ luồng H01/legacy cũ (`e6d5951`). Đã kiểm chứng **0 caller còn sót** trong `app/` và `src/`; Home/Tasks mở nhận việc inline bằng `CrewReceivingChoices` → `CrewR4TaskWorkflowPanel`. | Không khôi phục 10 route legacy này. | P3 |
| **C13** | `src/components/crew/CrewR4TaskWorkflowPanel.tsx` | `L1–L1246` | `L1–L1676` | `ADAPTED` | Android: `10`–`16` (`46HZQ` workspace, rules, camera, flash) · HTTP: M02/M03/M05/M08 PASS | Bổ sung `CrewR4WorkCamera` có flash + đổi cam (`6c5b3a0`), chặn GPS sai trước khi lưu (`3383c06`), khóa BEFORE/AFTER (`L567–L572`, `L722–L733`), `CrewSubmissionProgress` (`3ece907`), keyboard avoidance (`cbe4c48`), `recoveryScope` (`e75e22b`), `measurementRules` + `warrantyEndsAt` DateOnly (`b84f744`). | Giữ toàn bộ guard M02–M10/M31, GPS 60m/120m (NORMAL), cấm GPS AFTER (FAST_TRACK), khóa bộ ảnh và validation kích thước. | P1 |
| **C14** | `src/api/crewTaskR4Api.ts` *(M03 lỗi tiếng Anh `"Crew task request failed"`)* | N/A | `L1313–L1319` *(hiển thị tại `CrewR4TaskWorkflowPanel.tsx:904`)* | `GAP` | Android: `50-crew-9AW9R-accepted-done.png` (tái hiện thực tế) · HTTP: M03 400/409 | Nhánh fallback `classifyCrewR4Error` trả thẳng `parsed.detail ?? parsed.title` tiếng Anh từ BE `ProblemDetails` khi `code` chưa được map ở `L1092–L1311`. | Phải giữ `correlationId`, `retryable` và bảng mã đã Việt hóa; bổ sung map tiếng Việt cho mã lỗi M03 mới hoặc chặn chuỗi tiếng Anh thô lộ ra UI. | **P1** |
| **C15** | `src/api/crewTaskR4Api.ts` (`M08ProgressResponse`) & hiển thị M08 `incidents` theo PM11 | N/A | `L487–L505` | `NEW_BE` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | `M08ProgressResponse` chưa có trường `incidents`; chưa có UI hiển thị mã/lý do sự cố M08 theo PM11 trong `CrewR4TaskWorkflowPanel.tsx` hay `crewR4SubmissionJournal.ts`. | Giữ nguyên đối soát `receivedIds`/`pending*`/`reworkDefectIds`/`batches`/`timing` khi bổ sung `incidents` theo contract PM11. | **P1** |
| **C16** | `src/components/crew/CrewRepairFacts.tsx` + `CrewSafetyInstallation.tsx`, `CrewSafetyCheck.tsx`, `CrewSafetyAcknowledgement.tsx`, `CrewReviewRequest.tsx` | `L1–L110` *(gắn trong `wo-detail.tsx`)* | `L1–L119` *(0 screen caller)* | `NEED_OWNER_REVIEW` | Android: `NOT_RUN` (không có đường vào) · HTTP: N/A | Sau khi `wo-detail.tsx` chuyển sang `CrewR4TaskWorkflowPanel` (`e6d5951`), toàn bộ cụm Safety & ReviewRequest bị **mồ côi** (chỉ còn gọi trong test). | **Cần Owner quyết định:** R4 bỏ hẳn Safety/ReviewRequest hay cần gắn lại vào `CrewR4TaskWorkflowPanel`? | **P1** |
| **C17** | `src/components/crew/CrewLocalDraftPanel.tsx` | `L1–L100` | `L1–L99` | `NEED_OWNER_REVIEW` | Android: `NOT_RUN` · HTTP: `LOCAL_ONLY` | Bỏ nút `"Mở hồ sơ"` (`L84`) do route `field-review` bị xóa ở `e6d5951`; hiện chỉ còn `"Xem bản lưu gốc"` (chỉ đọc). | **Cần Owner xác nhận** chỉ giữ chế độ xem bản lưu gốc read-only cho draft legacy. | P2 |
| **C18** | `CrewOfflinePanel.tsx` *(orphaned)* + `NormalRepairPanel.tsx` & `CrewOfflineFieldTask.tsx` *(deleted)* | Có mặt ở `2b31f5e` | Mồ côi / đã xóa | `LEGACY` | Android: N/A · HTTP: N/A | Thay thế bởi `app/(crew)/sync.tsx` (CP-2) và luồng offline bundle trong `CrewR4TaskWorkflowPanel` (`e6d5951`). | Không khôi phục luồng offline/NORMAL tiền R4. | P3 |
| **C19** | `src/components/crew/CrewTaskMap.tsx` & `CrewLocationDirections.tsx` | `L1–L318` / `L1–L95` | `L1–L383` / `L1–L78` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | Chuyển sang R4 `getCrewTaskDetailR4` + `getCrewTaskBundleR4` + fallback SQLite; bỏ chọn đa đoạn legacy; bắt buộc `revalidate` marker online trước khi mở Google Maps (`e6d5951`, `e75e22b`). | Giữ revalidate tọa độ/phiên bản online trước khi dẫn đường và khả năng xem bản đồ offline. | P2 |
| **C20** | `src/components/crew/CrewSubmissionProgress.tsx` & `crewHomeTones.ts` | Mới / `L1–L13` | `L1–L66` / `L1–L35` | `ADAPTED` | Android: `06-crew-home-live.png`, `07-crew-tasks-live.png` · HTTP: N/A | Thêm thanh tiến độ nộp bài thống nhất với `UploadShimmer` (`3ece907`, `7f292b2`) và ánh xạ 4 loại nhiệm vụ M01 `SURVEY`/`MEASURE`/`FIELD`/`NORMAL` (`17de6ff`, `79ec8df`). | Giữ hiển thị tiến độ đơn nhất và ánh xạ kind R4. | P3 |

---

### 4.2. OPERATOR (`app/(drone)/` & `src/components/drone/`) — 16 mục (`O01`–`O16`)

| ID | Màn hình / Component | `anh-new@2b31f5e` | `r4@73f6805` | Phân loại | Android / HTTP | Điểm mất hoặc thay đổi & Commit gốc | Contract BE & Logic R4 bắt buộc giữ | Ưu tiên |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **O01** | `app/(drone)/_layout.tsx` | `L17–L24`, `L73` | `L17–L20`, `L69` | `ADAPTED` | Android: `24-op-home.png` · HTTP: N/A | Bỏ route prefix legacy (`request-decline`, `work-package`, `request`, `log`); đổi `StatusBar` `auto` → `dark` (`dbc6158`, `b27fcb0`). | Giữ tab prefix B6-only và dark status bar trên nền sáng. | P3 |
| **O02** | `app/(drone)/home.tsx` *(Hero & card Tiến độ hôm nay)* | `L110–L236`, `L656–L674` | `L117–L237`, `L647–L648` | `OWNER_APPROVED` | Android: `24-op-home.png` · HTTP: M15 PASS | Thay `DroneOverviewArt` bằng `OverviewRoadImage` (`terrain-hero.jpg`, `showDrone`) + `overview.panel`/`overview.stats`; xếp dọc `quickLinksStack` khi `width / fontScale < 270` (`adb624b`). | Giữ nguyên giao diện Home Operator đã duyệt. | P3 |
| **O03** | `app/(drone)/home.tsx` *(B6.1 metadata & B08/B09 refresh)* | `L108–L110`, `L142–L194`, `L546–L609` | `L106–L108`, `L140–L206`, `L550–L621` | `ADAPTED` | Android: `24-op-home.png` · HTTP: M15 PASS | Thêm `useVietnamMidnightRefresh`, `scheduleDroneB6Deadline`, chip `isLate` (`Nộp trễ`/`Quá hạn`), dòng `droneName`; bỏ legacy `OperatorTaskRow` (`b27fcb0`, `9317a76`). *(Lưu ý nhỏ P3: `dueFormat` ở `L106` thiếu `timeZone: 'Asia/Ho_Chi_Minh'`.)* | Giữ B08/B09 auto-refresh, B6.1 `isLate` & `droneName`. | P3 |
| **O04** | `app/(drone)/requests.tsx` | `L1–L505` | `L1–L405` | `ADAPTED` | Android: `25-op-requests.png`, `26-op-search-JNA2M.png` · HTTP: M15 + PM13 PASS | Bỏ tab legacy; thêm PM13 search debounce (`listDroneMissionsM15(cursor, 50, search)`), cursor pagination (`b6-survey-load-more`), `missionCode`, `droneName`, `droneB6StripLabel`, `isLate`, B08/B09 refresh (`b27fcb0`, `316120d`, `9317a76`). | Giữ PM13 server search + cursor pagination + UUID navigation. | P3 |
| **O05** | `app/(drone)/request-detail.tsx` *(Core B6 M16/M19/M32)* | `L589–L1000` (B6) + `L297–L588` (legacy) | `L1–L951` (B6-only) | `ADAPTED` | Android: `27`–`28`, `53`–`55` (`JNA2M`, `8JUGG`) · HTTP: M16/M17/M19/M32 PASS | Bỏ nhánh legacy `taskId`; thêm nút copy `missionCode` (`L594–L609`), `droneId`, `acceptedAt`/`firstSubmittedAt`/`isLate`, 2 bộ đếm clip (`submitted` + `checked`), `droneB6StripLabel`, highlight `recoveryLegId`, `scheduleDroneB6Deadline` (`b27fcb0`, `a381abd`, `316120d`, `9317a76`). | Giữ đọc lại M16/M19/M32, deep-link `recoveryLegId`, deadline refresh. | P3 |
| **O06** | `app/(drone)/request-detail.tsx` *(M17 durable response journal)* | `L254–L295` *(chỉ in-memory)* | `L50–L63`, `L204–L239`, `L288–L414` | `NEW_BE` | Android: `53`–`55` (`8JUGG` accept) · HTTP: M17 PASS | Bổ sung `openDroneB6ResponseJournal` + `reconcileB6ResponseWithMission` + `b6SubmittingLock` lưu bền vững `PENDING`/`ACCEPTED`/`REJECTED` kèm `If-Match` & `Idempotency-Key` qua restart (`6618662`). | Bắt buộc giữ journal M17 bền vững và đối soát M16 trước khi replay. | P3 |
| **O07** | `app/(drone)/request-detail.tsx` & `src/components/drone/DroneB6ClipPreview.tsx` *(Player B6.1)* | *(chưa có)* | `request-detail:L122,273–286,877–888,936–946`; `DroneB6ClipPreview:L1–L346` | `NEW_BE` | Android: `29`–`31` (`JNA2M` preview, ±5s, buffered back) · HTTP: Range 206 + M16 PASS | Trình phát B6.1 xác thực Bearer + `If-Match`, Range streaming, tua timeline + nút ±5s + fullscreen (`85478a9`), tối ưu `hasBufferedData` tránh loading khi tua trong buffer (`be2f1c9`), kiểm tra lại binding M16 lúc mở / `ABSENT` / foreground `AppState` (`6618662`). | Bắt buộc giữ nguyên Player B6.1 và bảo vệ M16 binding. | P3 |
| **O08** | `app/(drone)/survey-map.tsx` | `L1–L340` | `L1–L250` | `ADAPTED` | Android: `56-op-survey-map-full.png` · HTTP: M16 PASS | Bỏ nhánh legacy `useOperatorWorkPackage`; thay `Dải ${leg.stripId}` bằng `droneB6StripLabel(leg.stripId)` (`L202`, `L208`). Giữ nguyên MapLibre 2 biên/gap và dẫn đường centerline (`b27fcb0`, `316120d`). | Giữ bản đồ 2 biên + khoảng thiếu M19 và `droneB6StripLabel`. | P3 |
| **O09** | `app/(drone)/upload.tsx` *(Bố cục 4 thẻ & Timeline 4 bước)* | `L1093–L1280` | `L612–L889` | `MATCH` | Android: `68-upload-4card-after.png` · HTTP: M16/M19 PASS | Đã khôi phục hoàn chỉnh 4 thẻ (`Đối chiếu clip chặng`, `Video khảo sát (MP4)`, `Tiến trình chặng` 4 bước, `Đối soát độ phủ`) khớp `anh-new@2b31f5e` trong `c782eb4` và `73f6805`. | Giữ nguyên bố cục 4 thẻ + 4 mốc đã khôi phục. | P3 |
| **O10** | `app/(drone)/upload.tsx` & `src/components/drone/UploadTransferRate.tsx` *(Pause/Resume, ACK, M18/M19 guard)* | `upload:L1188`; `UploadTransferRate:L7–L24` | `upload:L150–153,244–262,404–420,485–533,616–680,799–838`; `UploadTransferRate:L7–L31` | `ADAPTED` | Android: `35`–`37`, `57`–`58`, `68` · HTTP: M25–M29 + M18/M19 PASS | Thêm tạm dừng/tiếp tục qua `AbortController` giữ journal part, thanh tiến độ theo byte đã ACK (khử lặp ACK ở bước 2), `UploadTransferRate compact`, bỏ chi tiết `X/Y phần`, khóa `isStaleReplacedCoverage`, kiểm binding `legId` biên nhận M18 (`0d1366a`, `be2f1c9`, `6618662`, `73f6805`). | Bắt buộc giữ toàn bộ multipart, SHA256, journal, ACK, pause/resume, recovery M27 và validation biên nhận M18/M19. | P3 |
| **O11** | `app/(drone)/sync.tsx` | `L180–L370` | `L21–L450` | `OWNER_APPROVED` | Android: `38-op-sync-tab.png` · HTTP: `LOCAL_ONLY` | CP-1 (`a2a9e64`) thống nhất khối tổng quan Warm Minimalism (`Dong-bo.png`), danh sách B6 recovery (`listDroneB6RecoveryItems`, deep-link `recoveryLegId`) và outbox legacy thu gọn ở phần phụ (`b27fcb0`, `571b21d`, `a2a9e64`). | Giữ nguyên UI CP-1 đã nghiệm thu và bộ đọc journal cục bộ. | P3 |
| **O12** | `app/(drone)/profile.tsx` | `L365` | `L365` | `OWNER_APPROVED` | Android: `39-op-profile-logout.png` · HTTP: M15 PASS | Căn lề nút Sửa hồ sơ (`1d0489f`). Các dòng còn lại khớp `2b31f5e`. | Giữ nguyên giao diện đã duyệt. | P3 |
| **O13** | `src/components/drone/DroneR4Art.tsx` | `L20–L24` | `L20–L23` | `OWNER_APPROVED` | Android: `39-op-profile-logout.png` · HTTP: N/A | Đổi ảnh bìa Profile sang `r4-profile-cover.jpg` (`e0e6fd7`). | Giữ ảnh bìa đã duyệt. | P3 |
| **O14** | `src/components/drone/DroneSheet.tsx` | `L20`, `L30` | `L20`, `L30–L31` | `ADAPTED` | Android: `54-op-m32-drones.png` · HTTP: N/A | Đặt `KeyboardAvoidingView behavior="height"` trên Android và `keyboardDismissMode="none"` để ô lý do từ chối không bị bàn phím che (`316120d`). | Giữ fix bàn phím Android. | P3 |
| **O15** | `src/components/drone/OperatorTaskRow.tsx` | `L1–L93` | `L1–L21` | `ADAPTED` | Android: `24-op-home.png`, `25-op-requests.png` · HTTP: N/A | Xóa component legacy `OperatorTaskRow`; giữ lại `OperatorTaskSkeleton` dùng cho trạng thái tải (`b27fcb0`). | Giữ `OperatorTaskSkeleton`. | P3 |
| **O16** | 3 route Drone legacy (`log.tsx`, `request-decline.tsx`, `work-package.tsx`) + 7 component legacy (`DroneDatasetReadbackPanel`, `DroneTaskCommandPanel`, `DroneUploadRecoveryList`, `OperatorLocalFiles`, `OperatorSubmittedVideos`, `VideoPreparationStatus`, `VideoPreview`) | 10 file (tổng ~1.947 dòng) | *(đã xóa)* | `LEGACY` | Android: N/A (verified 0 caller) · HTTP: N/A | Toàn bộ thay thế bởi B6 `request-detail.tsx`, `upload.tsx`, `sync.tsx` và `DroneB6ClipPreview.tsx` (`b27fcb0`). *(Ghi nhận `OperatorLocalTasks.tsx` không tồn tại ở cả hai nhánh.)* | Không khôi phục 10 file legacy này. | P3 |

---

### 4.3. REPORTER (`app/(reporter)/` & `src/components/reporter/`) — 15 mục (`R01`–`R15`)

| ID | Màn hình / Component | `anh-new@2b31f5e` | `r4@73f6805` | Phân loại | Android / HTTP | Điểm mất hoặc thay đổi & Commit gốc | Contract BE & Logic R4 bắt buộc giữ | Ưu tiên |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **R01** | `app/(reporter)/_layout.tsx` | `L13–L36`, `L102` | `L13–L35`, `L101` | `ADAPTED` | Android: `40-rp-home.png` · HTTP: N/A | Bỏ `REPORTER_CAPTURE` khỏi `activeRoutes`; đổi `StatusBar` `auto` → `dark` (`e2930ee`, `dbc6158`). | Giữ ẩn dock khi mở bàn phím và dark status bar. | P3 |
| **R02** | `app/(reporter)/capture.tsx` | `L1–L261` | *(đã xóa)* | `LEGACY` | Android: N/A (camera inline `60-rp-camera.png`) · HTTP: N/A | Xóa màn chụp ảnh legacy `uploadsStore` vốn không còn caller; chụp ảnh đi trực tiếp qua `ReporterCameraModal` trong `report.tsx` & `report-supplement.tsx` (`e2930ee`). | Không khôi phục `capture.tsx`; giữ `CAMERA_FIRST_GPS_V1`. | P3 |
| **R03** | `app/(reporter)/home.tsx` *(Hero & card Tiến độ hôm nay)* | `L195–L276`, `L492–L513` | `L126–L210`, `L411–L416` | `OWNER_APPROVED` | Android: `40-rp-home.png` · HTTP: GET reports PASS | Thay `ReporterOverviewArt` bằng `OverviewRoadImage` (`terrain-road.png`) & `homeOverviewStyles` (`adb624b`). | Giữ nguyên giao diện Home Reporter đã duyệt. | P3 |
| **R04** | `app/(reporter)/home.tsx` *(Dot 06, PM13, header)* | `L1–L20`, `L50–L137`, `L387–L445` | `L1–L24`, `L40–L63`, `L319–L363` | `ADAPTED` | Android: `40-rp-home.png` · HTTP: GET reports PASS | Ghim `ReporterHeader` với múi giờ `Asia/Ho_Chi_Minh`; thêm guard `statusesKnown` (Dot 06), bỏ chip `routingStatus`, tách `ReporterReportThumbnail`, dùng PM13 `reportCode` (`dbc6158`, `d4aa2e8`, `49175f0`, `e2930ee`, `eea6f20`). | Giữ Dot 06 `statusesKnown`, không hiển thị `routingStatus`, PM13 `reportCode`. | P3 |
| **R05** | `app/(reporter)/report.tsx` | `L79–L83`, `L359–L440`, `L620–L640` | `L79–L81`, `L357–L412`, `L591–L595` | `ADAPTED` | Android: `60-rp-camera.png`, `63-rp-submitted-done.png` (`MLURT`) · HTTP: POST report PASS | Gọn phần GPS: chuyển thẻ trạng thái GPS + bản đồ sang `ReporterLocationMap capture`; nhãn nút `Chụp ảnh chính`/`Chụp ảnh phụ`; truyền `supplementRequestId`; retry bằng `pendingDraft.request` đã đóng băng (`ee917db`, `0a51800`). | Giữ `CAMERA_FIRST_GPS_V1`, `locationSource === 'CAPTURE'`, frozen draft retry. | P3 |
| **R06** | `app/(reporter)/track.tsx` *(FlatList, PM13 search/cursor, Dot 06)* | `L1–L346` | `L1–L348` | `ADAPTED` | Android: `41-rp-list.png`, `42-rp-search-YM9VC.png`, `64-rp-list-2-reports.png` · HTTP: GET reports?search PASS | Đổi `ScrollView` → `FlatList` + `onViewableItemsChanged` + `ReporterReportThumbnail`; thêm PM13 debounced server search & phân trang (`Tải thêm phản ánh`), hiển thị `reportCode`; dùng `publicStatus` Dot 06 (`d4aa2e8`, `49175f0`, `e2930ee`, `eea6f20`). | Giữ PM13 server search + cursor reset khi đổi từ khóa + Dot 06 `publicStatus`. | P3 |
| **R07** | `app/(reporter)/track.tsx` *(Empty-state khi server search trả 0 kết quả)* | `L252–L260` | `L252–L260` | `GAP` | Android: `NOT_RUN` (đã test có kết quả `YM9VC`, chưa test 0 kết quả) · HTTP: `NOT_RUN` | Khi `debouncedSearch` khác rỗng và server trả `reports.length === 0`, màn hình vẫn hiện `"Bạn chưa gửi phản ánh nào bằng email này."` thay vì `"Không có phản ánh phù hợp"`. | Giữ nguyên logic gọi API search; chỉ chỉnh điều kiện câu chữ empty-state khi có từ khóa tìm kiếm. | **P2** |
| **R08** | `app/(reporter)/report-detail.tsx` | `L1–L490` | `L1–L521` | `ADAPTED` | Android: `43-rp-detail.png` (`YM9VC`) · HTTP: GET detail + progress PASS | PM13 `reportCode`; Dot 06 `publicStatus` (bỏ danh sách `m13-progress-card` cũ), thẻ `Công bố sửa chữa · {publication.label}`, mục `Ảnh hoàn công ({afterPhotoIds.length})`, nút bổ sung tự nguyện theo `canAddSupplement`, chuẩn hóa `EvidencePreview` dùng cache riêng (`895725d`, `49175f0`, `e2930ee`, `7305d55`, `eea6f20`). | Giữ Dot 06 `publicStatus`, `afterPhotoIds`, `publication`, `canAddSupplement` M12, private cache cleanup. | P3 |
| **R09** | `app/(reporter)/report-supplement.tsx` | `L1–L630` | `L1–L607` | `ADAPTED` | Android: `NOT_RUN` (chưa có ca `NEED_SUPPLEMENT` trên QA) · HTTP: `NOT_RUN` | PM13 `reportCode`; bổ sung recovery R4 (`frozen`, `readbackOnly`, `lineageChanged` theo `supplementRequestId`), nút chuyển thành `'Đối soát hồ sơ đã gửi'`, xử lý `409 already_dispatched` & `409`/`412` (`0a51800`, `eea6f20`). | Giữ frozen command, `readbackOnly` recovery và guard `supplementRequestId`. | P3 |
| **R10** | `app/(reporter)/account.tsx` | `L70–L82`, `L112–L129` | `L70–L84`, `L114–L137` | `OWNER_APPROVED` | Android: `45-rp-account.png` · HTTP: N/A | Bố cục thẻ định danh + avatar nổi + nút `Xem hồ sơ phản ánh` full-width có mũi tên (`1830963`). | Giữ nguyên giao diện đã duyệt. | P3 |
| **R11** | `app/(reporter)/profile.tsx` & `src/components/reporter/ReporterR4Art.tsx` | `profile:L1–L12`; `ReporterR4Art:L6–L26` | `profile:L1–L12`; `ReporterR4Art:L6–L28` | `OWNER_APPROVED` | Android: `NOT_RUN` · HTTP: N/A | Đổi ảnh bìa Profile sang `r4-profile-cover.jpg` (`e0e6fd7`, `1830963`). *(Lưu ý P3: `ReporterOverviewArt()` ở `L11–L15` là dead code.)* | Giữ ảnh bìa đã duyệt. | P3 |
| **R12** | `app/(reporter)/feedback.tsx` & `app/(reporter)/uploads.tsx` | Toàn bộ | Toàn bộ (0 diff) | `MATCH` | Android: `NOT_RUN` · HTTP: N/A | Không có thay đổi nào so với `origin/anh-new@2b31f5e`. | Giữ nguyên. | — |
| **R13** | `src/components/reporter/ReporterLocationMap.ts` | `L8–L127` | `L8–L181` | `ADAPTED` | Android: `43-rp-detail.png`, `63-rp-submitted-done.png` · HTTP: N/A | Thêm chế độ `capture` (banner trạng thái GPS, chỉ mount map khi có fix, vòng tròn sai số ngoài 60m màu `#9a4106`, `controlsPlacement: 'below'`) (`ee917db`, `7eba20f`). | Giữ không vẽ route/edgeLine của dự án, giữ điều khiển dưới map tránh che ghim. | P3 |
| **R14** | `src/components/reporter/ReporterReportThumbnail.tsx` | *(mới)* | `L1–L72` | `ADAPTED` | Android: `40-rp-home.png`, `41-rp-list.png` · HTTP: GET private preview PASS | Component dùng chung cho `home.tsx` & `track.tsx`, tải theo `visible`, tái sử dụng cache `openPrivateReportPreview` và giải phóng handle khi unmount (`d4aa2e8`). | Giữ cache reuse và cleanup handle. | P3 |
| **R15** | 8 component Reporter không đổi (`Button`, `PhotoDetails`, `PhotoUploadStatus`, `ReporterCameraModal`, `ReporterPhotoViewer`, `appearance`, `keyboardVisibility`, `logoutTransition`) | Toàn bộ | Toàn bộ (0 diff) | `MATCH` | Android: `60-rp-camera.png` (CameraModal); còn lại `NOT_RUN` · HTTP: N/A | Khớp 100% `origin/anh-new@2b31f5e`. | Giữ nguyên. | — |

---

### 4.4. AUTH & ROOT (`app/(auth)/`, `app/_layout.tsx`, `app/index.tsx`, `src/components/login/`) — 6 mục (`A01`–`A06`)

| ID | Màn hình / Component | `anh-new@2b31f5e` | `r4@73f6805` | Phân loại | Android / HTTP | Điểm mất hoặc thay đổi & Commit gốc | Contract BE & Logic R4 bắt buộc giữ | Ưu tiên |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **A01** | `app/(auth)/index.tsx` & `src/components/login/CinematicLoginField.tsx` | `index:L307`; `Field:L1–L30` | `index:L307`; `Field:L1–L32` | `OWNER_APPROVED` | Android: Đã chạy đăng nhập 3 role trên Note20 · HTTP: POST login PASS | Chiều cao ô nhập tự co giãn theo `fontScale`, `passwordToggle` căn đều 48px (`e0e6fd7`). | Giữ giao diện Login đã duyệt và hỗ trợ `fontScale`. | P3 |
| **A02** | `app/(auth)/force-change-password.tsx` | `L1–L206` | `L1–L221` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | Bọc `KeyboardAvoidingView`, thêm `StatusBar dark` và `revealInput` tự cuộn ô đang nhập lên trên bàn phím Android (`dbc6158`). | Giữ fix bàn phím Android/iOS. | P3 |
| **A03** | `app/(auth)/_layout.tsx`, `register.tsx`, `otp-verify.tsx`, `src/components/login/LoginMotion.tsx` | Toàn bộ | Toàn bộ (0 diff) | `MATCH` | Android: `NOT_RUN` · HTTP: `NOT_RUN` | Khớp 100% `origin/anh-new@2b31f5e`. *(Không có `forgot-password.tsx` ở cả hai nhánh.)* | Giữ nguyên. | — |
| **A04** | `app/_layout.tsx` *(Logo khôi phục phiên)* | `L161–L180` | `L161–L171` | `OWNER_APPROVED` | Android: Đã quan sát khi cold restart Note20 · HTTP: N/A | Bỏ khung hộp `logoBacking`, cố định `loadingLogo` rộng `96` (`ab8735e`). | Giữ giao diện splash/restore đã duyệt. | P3 |
| **A05** | `app/_layout.tsx` *(Bỏ nút `OperatorLocalTasks`)* | `L9–L14`, `L116–L135` | `L9–L13`, `L115–L136` | `LEGACY` | Android: N/A · HTTP: N/A | Bỏ modal legacy `OperatorLocalTasks` vì Operator B6 đã dùng tab Đồng bộ; giữ nguyên `LocalSavedDrafts` cho `REPAIR_CREW` & `REPORTER` (`b27fcb0`). | Giữ `LocalSavedDrafts` fallback offline cho Crew & Reporter. | P3 |
| **A06** | `app/index.tsx` | Toàn bộ | Toàn bộ (0 diff) | `MATCH` | Android: Đã chạy điều hướng role · HTTP: N/A | Khớp 100% `origin/anh-new@2b31f5e`. | Giữ nguyên. | — |

---

### 4.5. SHARED, MAP, TOKENS & ROUTES (`src/components/`, `src/design-tokens.ts`, `src/constants/routes.ts`) — 11 mục (`S01`–`S11`)

| ID | Thành phần | `anh-new@2b31f5e` | `r4@73f6805` | Phân loại | Android / HTTP | Điểm mất hoặc thay đổi & Commit gốc | Contract BE & Logic R4 bắt buộc giữ | Ưu tiên |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **S01** | `src/components/OverviewRoadImage.tsx` | *(mới)* | `L1–L46` | `OWNER_APPROVED` | Android: `06`, `24`, `40` · HTTP: N/A | Ảnh nền đường bộ/drone + lớp phủ + `homeOverviewStyles` dùng chung cho Home 3 vai trò (`dbc6158`, `31cbc48`, `adb624b`). | Giữ nguyên component đã duyệt. | P3 |
| **S02** | `src/components/map/RoadGuardMapLibre.tsx`, `.web.tsx` & `MapControlsBelow.tsx` | `L3–L246` / `L34–L250` / *(mới)* | `L3–L260` / `L35–L268` / `L1–L79` | `ADAPTED` | Android: `27`, `43`, `56`, `63` · HTTP: N/A | Thêm prop tùy chọn `controlsPlacement?: 'overlay' \| 'below'` (mặc định `'overlay'` không ảnh hưởng Crew/Operator; Reporter dùng `'below'` để không che ghim) (`ee917db`, `7eba20f`). | Giữ tương thích ngược `'overlay'` và chế độ `'below'`. | P3 |
| **S03** | `src/components/SafeAreaScreen.tsx` | `L1–L55` | `L1–L56` | `ADAPTED` | Android: Toàn app · HTTP: N/A | Thêm prop tùy chọn `keyboardDismissMode` để form Crew không đóng bàn phím khi cuộn (`cbe4c48`). | Giữ mặc định cũ khi không truyền prop. | P3 |
| **S04** | `src/components/ViewFinder.tsx` | `L14–L19`, `L89–L94`, `L193–L201` | `L14–L20`, `L89–L95`, `L195–L207` | `ADAPTED` | Android: `15-crew-camera-open.png`, `16-crew-camera-flash-on.png` · HTTP: N/A | Thêm prop tùy chọn `validateCapture` chặn lưu ảnh sai tọa độ trước khi ghi đĩa (`3383c06`). | Giữ kiểm tra GPS trước khi chụp ở Crew R4. | P3 |
| **S05** | `src/components/UploadShimmer.tsx` | *(mới)* | `L1–L53` | `ADAPTED` | Android: `NOT_RUN` · HTTP: N/A | Shimmer tiến độ tôn trọng `reducedMotion` & `AppState` dùng trong `CrewSubmissionProgress` (`3ece907`). | Giữ tối ưu pin/animation. | P3 |
| **S06** | `src/components/LocalSavedDrafts.tsx` | `L1–L170` | `L1–L130` | `ADAPTED` | Android: `NOT_RUN` · HTTP: `LOCAL_ONLY` | Bỏ trình sửa số đo offline legacy của Crew; giữ xem hồ sơ cục bộ chỉ đọc và khôi phục nháp Reporter (`e6d5951`). | Giữ xem bản lưu cục bộ không ghi đè dữ liệu đã ký. | P3 |
| **S07** | `src/constants/routes.ts` | `L20–L55` | `L20–L46` | `LEGACY` | Android: N/A · HTTP: N/A | Xóa 9 hằng route legacy tương ứng các màn đã xóa (`REPORTER_CAPTURE`, 5 route Crew, 3 route Drone) (`e2930ee`, `e6d5951`, `b27fcb0`). | Giữ bảng route R4/B6 sạch. | P3 |
| **S08** | `src/components/TerrainHomeHero.tsx` | *(mới)* | `L1–L34` *(0 caller)* | `LEGACY` | Android: N/A · HTTP: N/A | Dead code còn sót sau khi `OverviewRoadImage` thay thế (`37b4bbd` → `adb624b`). | Có thể dọn ở checkpoint cleanup P3. | P3 |
| **S09** | `src/components/AppHeader.tsx`, `ReporterHeader.tsx`, `src/design-tokens.ts` | `AppHeader:L5–95`; `ReporterHeader:L1–42`; `tokens:L93–102` | `AppHeader:L5–98`; `ReporterHeader:L1–44`; `tokens:L93–103` | `MATCH` | Android: Toàn app · HTTP: N/A | Chỉ thêm style nhánh `terrain` (`crewHero`/`operatorHero`/`hero`, `headerScrim`) từ `37b4bbd`; không màn nào truyền prop này nên hiển thị thực tế khớp 100% `anh-new`. | Giữ nguyên token Warm Minimalism; tùy chọn dọn dead variant ở P3. | P3 |
| **S10** | Các component dùng chung cơ bản khác (`Card`, `Chip`, `EmptyState`, `DisplayCodeText`, `ConfirmDialog`, `FloatingDock`, v.v.) | Toàn bộ | Toàn bộ (0 diff đáng kể) | `MATCH` | Android: Đã kiểm trên các màn chính · HTTP: N/A | Khớp thiết kế `origin/anh-new@2b31f5e` và `skills/DESIGN.md`. | Giữ nguyên Warm Minimalism Design System. | — |
| **S11** | Delta BE local (`be3e3223`) vs BE QA live (`54bf8afa` / PM29) | N/A | Chưa đồng bộ repo BE local | `UNKNOWN` | Android: `NOT_RUN` · HTTP: Một phần qua `news.md` | Repo BE local chậm hơn QA live (`54bf8afa`); cần kéo BE local hoặc đọc contract PM29 chi tiết trước khi chốt danh sách mã lỗi `ProblemDetails` mới của M03 và schema đầy đủ của M08 `incidents` PM11. | Không tự đoán mã lỗi hay tên trường DTO khi chưa xác minh contract BE `54bf8afa`. | **P1** |

---

## 5. Tổng hợp theo nhóm hành động

### 5.1. Thành phần `OWNER_APPROVED` bắt buộc giữ nguyên (12 mục)
- **Home Hero & Card Tiến độ hôm nay (3 vai trò):** `C02` (`app/(crew)/home.tsx`), `O02` (`app/(drone)/home.tsx`), `R03` (`app/(reporter)/home.tsx`), `S01` (`src/components/OverviewRoadImage.tsx`).
- **Profile Cover & Bố cục tài khoản / nút Sửa hồ sơ:** `C10` (`app/(crew)/profile.tsx`), `O12` (`app/(drone)/profile.tsx`), `O13` (`src/components/drone/DroneR4Art.tsx`), `R10` (`app/(reporter)/account.tsx`), `R11` (`app/(reporter)/profile.tsx`, `ReporterR4Art.tsx`).
- **Auth & Splash:** `A01` (`app/(auth)/index.tsx`, `CinematicLoginField.tsx`), `A04` (`app/_layout.tsx` logo 96×96).
- **Operator Sync CP-1:** `O11` (`app/(drone)/sync.tsx`).

### 5.2. Thành phần `RESTORE` (0 mục)
- **Không có mục `RESTORE` nào còn tồn đọng.** Hai điểm lệch lớn nhất từng ghi nhận trước đây — Operator Sync (`a2a9e64`) và Operator Upload 4 thẻ + Timeline 4 bước (`c782eb4`, `73f6805`) — đều đã được khôi phục đúng chuẩn `origin/anh-new@2b31f5e`.

### 5.3. Thành phần `NEED_OWNER_REVIEW` cần Owner quyết định trước khi sửa (2 mục)
1. **`C16` (P1) — Cụm `CrewRepairFacts` + `CrewSafety*` + `CrewReviewRequest` bị mồ côi sau `e6d5951`:**
   - Hiện 0 screen caller; các màn kiểm tra an toàn trước sửa chữa và yêu cầu rà soát không còn đường truy cập.
   - **Đề nghị Owner chốt:** (A) R4 chính thức bỏ cụm Safety/ReviewRequest cũ → giữ trạng thái hiện tại và dọn dead code, **hay** (B) R4 vẫn yêu cầu hiển thị → gắn lại vào `CrewR4TaskWorkflowPanel.tsx`.
2. **`C17` (P2) — `CrewLocalDraftPanel.tsx` bỏ nút `"Mở hồ sơ"` (`e6d5951`):**
   - Hiện chỉ còn `"Xem bản lưu gốc"` (chỉ đọc) vì route `field-review` đã xóa.
   - **Đề nghị Owner xác nhận:** chấp nhận chỉ đọc cho draft legacy.

### 5.4. Thành phần `GAP` & `NEW_BE` cần xử lý ở các checkpoint sau (6 mục)
- **P1 (`C14` — GAP):** `src/api/crewTaskR4Api.ts:1313–1319` (`classifyCrewR4Error`) đang để lọt thông báo tiếng Anh thô từ BE `ProblemDetails` (ví dụ `"Crew task request failed"` khi bấm nhận nhiệm vụ quá hạn `9AW9R`).
- **P1 (`C15` — NEW_BE):** `src/api/crewTaskR4Api.ts:487–505` (`M08ProgressResponse`) và `CrewR4TaskWorkflowPanel.tsx` chưa đọc và hiển thị trường `incidents` theo PM11.
- **P1 (`S11` — UNKNOWN):** Đồng bộ tham chiếu BE local `be3e3223` lên `54bf8afa` (PM29) để xác minh chính xác contract mã lỗi M03 và payload `incidents` M08 trước khi code `C14`/`C15`.
- **P2 (`C05` — GAP):** `app/(crew)/tasks.tsx:433–599` khi cold-start offline không có lối mở các nhiệm vụ đã tải sẵn (`46HZQ`), buộc phải chuyển sang tab Đồng bộ.
- **P2 (`R07` — GAP):** `app/(reporter)/track.tsx:252–260` hiện sai thông điệp rỗng (`"Bạn chưa gửi phản ánh nào bằng email này."`) khi tìm kiếm server PM13 trả về 0 kết quả.
- **P3 (nhỏ):** `app/(drone)/home.tsx:106` thiếu `timeZone: 'Asia/Ho_Chi_Minh'` ở `dueFormat`; dead code `TerrainHomeHero.tsx`, `ReporterOverviewArt`, nhánh `terrain` trong `AppHeader`/`ReporterHeader`/`design-tokens.ts`.

---

## 6. Danh sách file dự kiến cần sửa theo vai trò & Đề xuất Checkpoint tiếp theo

### 6.1. Phạm vi file dự kiến theo vai trò (chỉ thực hiện sau khi Owner duyệt)

- **Crew:**
  - `src/api/crewTaskR4Api.ts` (`C14` Việt hóa fallback lỗi M03; `C15` parse `M08ProgressResponse.incidents` theo PM11)
  - `src/components/crew/CrewR4TaskWorkflowPanel.tsx` (`C15` hiển thị M08 `incidents`; tùy chọn `C16` nếu Owner yêu cầu gắn lại Safety/Review)
  - `app/(crew)/tasks.tsx` (`C05` lối vào/fallback bản lưu cục bộ khi cold-start offline)
- **Reporter:**
  - `app/(reporter)/track.tsx` (`R07` câu chữ empty-state khi server search trả 0 kết quả)
- **Operator:**
  - `app/(drone)/home.tsx` *(tùy chọn P3: bổ sung `timeZone: 'Asia/Ho_Chi_Minh'` ở `L106`)*
- **Shared / Cleanup (P3 tùy chọn):**
  - `src/components/TerrainHomeHero.tsx`, `src/components/reporter/ReporterR4Art.tsx`, `src/components/AppHeader.tsx`, `src/components/ReporterHeader.tsx`, `src/design-tokens.ts`

### 6.2. Lộ trình Checkpoint đề xuất sau CP01

| Checkpoint | Phạm vi | Mức ưu tiên | Điều kiện tiên quyết |
| :--- | :--- | :--- | :--- |
| **CP02 — Crew P1 Contract & Error Fix** | Đóng `C14` (Việt hóa lỗi M03 `classifyCrewR4Error`) + `C15` (M08 `incidents` PM11) sau khi xác minh contract BE `54bf8afa` (`S11`). | **P1** | Owner duyệt CP02 + xác minh DTO BE `54bf8afa` |
| **CP03 — Crew Owner Decisions & Offline Tasks UX** | Thực thi quyết định Owner cho `C16` (Safety/ReviewRequest) và `C17` (`CrewLocalDraftPanel`); đóng `C05` (mở nhiệm vụ đã tải khi offline từ tab Tasks). | **P1 / P2** | Owner chốt quyết định `C16`, `C17` |
| **CP04 — Reporter & Operator Minor Polish** | Đóng `R07` (empty-state tìm kiếm 0 kết quả ở `track.tsx`), thêm `Asia/Ho_Chi_Minh` ở `app/(drone)/home.tsx:106`, và kiểm chứng Android các màn `NOT_RUN` quan trọng (`report-supplement`, `task-map`, `notifications`, `force-change-password`). | **P2 / P3** | Owner duyệt CP04 |
| **CP05 — Dead Code Cleanup & Final Gate** | Dọn dead code P3 (`TerrainHomeHero.tsx`, `ReporterOverviewArt`, `CrewOfflinePanel.tsx`, các component mồ côi nếu Owner chốt bỏ), chạy full regression + typecheck + Android E2E cuối cùng. | **P3** | Hoàn tất CP02–CP04 |

---

## 7. Thống kê tổng hợp phân loại (9 nhãn)

Tổng số mục đối chiếu trong Mục 4: **68 mục** (`Crew: 20`, `Operator: 16`, `Reporter: 15`, `Auth & Root: 6`, `Shared/Map/Tokens/Routes: 11`).

| Phân loại | Số lượng | Danh sách ID |
| :--- | :---: | :--- |
| **MATCH** | **7** | `O09`, `R12`, `R15`, `A03`, `A06`, `S09`, `S10` |
| **OWNER_APPROVED** | **12** | `C02`, `C10`, `O02`, `O11`, `O12`, `O13`, `R03`, `R10`, `R11`, `A01`, `A04`, `S01` |
| **ADAPTED** | **33** | `C01`, `C03`, `C04`, `C06`, `C07`, `C08`, `C09`, `C11`, `C13`, `C19`, `C20`, `O01`, `O03`, `O04`, `O05`, `O08`, `O10`, `O14`, `O15`, `R01`, `R04`, `R05`, `R06`, `R08`, `R09`, `R13`, `R14`, `A02`, `S02`, `S03`, `S04`, `S05`, `S06` |
| **RESTORE** | **0** | *(không có)* |
| **GAP** | **3** | `C05`, `C14`, `R07` |
| **LEGACY** | **7** | `C12`, `C18`, `O16`, `R02`, `A05`, `S07`, `S08` |
| **NEW_BE** | **3** | `C15`, `O06`, `O07` |
| **NEED_OWNER_REVIEW** | **2** | `C16`, `C17` |
| **UNKNOWN** | **1** | `S11` |
| **TỔNG CỘNG** | **68** | — |
