# AGENTS.md — RoadGuard Mobile

Entrypoint cho mọi agent. Chỉ đọc thêm nguồn đúng task; không nạp toàn bộ specs, worklogs hoặc skill references.

**Luôn dùng Superpowers cho mọi nhiệm vụ trong repo Mobile, kể cả khi tiếp tục một phiên trước.** Bắt đầu bằng `superpowers:using-superpowers`, đọc và áp dụng các skill phù hợp với bước đang thực hiện. Khi nhận góp ý, đối chiếu với phạm vi đã duyệt và kiểm lại phần thay đổi. Trước khi báo hoàn thành, dùng `superpowers:verification-before-completion` và ghi rõ kết quả thực tế. Với giao diện, áp dụng đồng thời các skill bắt buộc tại mục 6.

## Bắt đầu một màn Mobile

**Chuẩn đã duyệt 14/12/2026** dùng [Crew tại `1b35a5a`](docs/design/crew-390/reference/README.md) làm mẫu chung cho Crew, Drone Operator, Reporter và Auth. Mở [$roadguard-mobile-ui](.agents/skills/roadguard-mobile-ui/SKILL.md) trước khi thiết kế, sửa UI hay gắn API vào màn. Nếu phiên không tự nạp skill, mở trực tiếp file đã liên kết.

1. Đọc [DESIGN mục 1A–1C](skills/DESIGN.md), [bộ layout dùng chung 390 px](docs/design/shared-390/LAYOUT-GUIDE.md) và mở ảnh gần nhất trong gallery. Chọn kiểu màn theo quyết định người dùng cần đưa ra. Nạp trực tiếp `docs/design/shared-390/roadguard-390.css` + `roadguard-shell.js` cho bản preview mới để giữ đồng bộ bảng màu Web Hoàng Hải, kiểu chữ, khoảng cách, mật độ, thanh dưới và các sheet chuẩn. Không sao chép quyền, tab, KPI hoặc trạng thái Crew sang vai trò khác.
2. Dùng [phiếu và prompt mẫu](.agents/skills/roadguard-mobile-ui/assets/screen.md). Nếu có dữ liệu, đối chiếu [API theo vai trò](.agents/skills/roadguard-mobile-ui/references/api.md) với [chỉ mục nguồn BE RC4.1 & B3/B4](docs/roadguard/CURRENT.md) và BE đã pin trước khi nối màn. Mọi nhãn, số và nút phải có nguồn hoặc được ghi rõ là mô phỏng.
3. Áp dụng [rule kiểm UI](.agents/rules/mobile-ui.md). Màn mới làm preview Chrome 390 px để duyệt trước. Chỉ tích hợp thật khi được giao; khi gắn API vào `app/` và `src/` **tuyệt đối không để lại bất kỳ phần hard-code, nhãn `"Bản mẫu"`, công cụ mô phỏng GPS/lỗi hay fixture preview nào** (xem mục 5 [LAYOUT-GUIDE](docs/design/shared-390/LAYOUT-GUIDE.md)). Phân biệt kết quả kiểm preview, HTTP và native. Không yêu cầu duyệt lại phần đã chốt.

## 1. Authority và phạm vi

Áp dụng [canonical governance](docs/specs/00_Governance/01_Authority-and-Source-of-Truth.md):

| Trục | Authority |
|---|---|
| Business | Quyết định owner mới nhất có scope/ngày/nguồn + canonical governance |
| Implementation | Controller/DTO/service/repository/guard BE tại SHA đã pin + HTTP contract được ủy quyền |
| Verification | Lệnh thực thi, SHA, môi trường, output và giới hạn; logic/HTTP/native/Android là các trục riêng |
| Lịch sử | Scaffold, mock, worklog/spec cũ chỉ để truy vết, không cấp production authority |

Canonical 17_10 đè tài liệu lịch sử (`14-9/`, `22_9/`, `27_9_V3`, `28_9`, spec v1/v2), không đè quyết định owner hiện hành, governance, current BE hoặc executed evidence. Owner khác source: ghi EXPECTED/ACTUAL + `PRODUCT_SOURCE_GAP`. Thiếu wire/guard: `BE_CONTRACT_GAP`; thiếu discovery: `BE_DISCOVERY_GAP`; thiếu fixture: `BE_FIXTURE_BLOCKED`. Fail closed bước phụ thuộc, tiếp tục phần độc lập an toàn.

Catalog 241 operations / 223 paths / 357 schemas / 47 controllers là snapshot Phase2C 15/10/2026 tại `36c3a1d273f17dd29b816136ae0182a821fd79e4`, không phải số lượng hiện hành. Inventory mới phải có method/path/actor/status/SHA/delta; không tự đổi thành 260.

Agent thực hiện đúng nhiệm vụ, phạm vi, quyền hạn và chế độ owner cấp trong prompt, gồm quyền sửa code/UI, build APK, kiểm thử Android và điều kiện bàn giao. `IMPLEMENT_AND_SELF_REVIEW` chỉ sửa trong allowlist được giao; review độc lập mặc định `AUDIT_READ_ONLY` (chỉ đọc/search/git show/báo trong chat; không sửa source, worklog, fixture, index hay commit). Ngoài scope: báo file/lý do/tác động trước khi sửa. Worklog chỉ ghi khi task cho phép, attribution đúng mode/reviewer/SHA/evidence.

## 2. Invariants sản phẩm

- **Bê tông Hoàng Hải** — Công ty TNHH Xây dựng Bê tông Hoàng Hải; package `com.hoanghai.roadguard`, scheme `roadguard`, email nội bộ `@hoanghai.vn`. Bỏ Cát Tường/`com.cattuong`/`@cattuong.vn`/`CT-`; không tự chế prefix `HH-`.
- Mobile chỉ có `REPAIR_CREW` (`(crew)`), `DRONE_OPERATOR` (`(drone)`), `REPORTER` (`(reporter)`). PM/Supervisor thuộc Web; bản mobile lịch sử tại `8df1740` không cấp quyền hiện hành. Wire→local role phải qua adapter. Reporter đăng ký email + password + OTP, không tự thêm tracking công khai.
- Fast Track P1 ở màn cũ giữ guard API-146, quyền đo/sửa, BEFORE, policy revision, package/item/binding/itemVersion và precondition hiện hữu. `MEASURE_ONLY` không tự cấp quyền sửa. CrewTask mới theo [bản đồ B3/B4](docs/design/crew-390/CREW-API.md) và hợp đồng đã pin. Đánh giá tại máy theo gói đúng nhiệm vụ, không hardcode ngưỡng. Không lấy ảnh tham khảo của PM thay ảnh Crew. Tách đánh giá tại máy, đồng bộ và PM duyệt. Không thêm bước Supervisor duyệt Fast Track.
- UD-06: UI `app/` không input/render tiền, dự toán, kinh phí hoặc định mức/tiêu hao vật tư. Dùng **phương án kỹ thuật + kích thước thực tế (m²/cm/m) + thời hạn**.
- BTXM theo TCVN 10380:2014 (dày 18–22cm, tấm 3.5m × 5.0m); cấm asphalt/LiDAR. Khảo sát 4K RGB + DSM/OpenDroneMap. Pilot ĐH.05, Bình Chánh: Vĩnh Lộc B, Cầu Bà Lát Km01+850, Tân Kiên Km03+100; không biến pilot thành dữ liệu runtime giả.
- Nguồn loại lỗi tại [defect-types.ts](src/constants/defect-types.ts). Dùng `DefectTypeCode`, `defectTypeLabel(code)` và danh mục đúng phiên bản. Không sao chép enum cũ hoặc mượn quyền PM.
- GeoJSON/WGS84 wire `[lon, lat]`. Bản đồ trong mẫu dùng MapLibre. Crew đến điểm được giao, Drone theo tuyến hoặc chặng được giao. Không thêm điểm tiếp cận Drone. Không tự cài provider native.

### Phản hồi Mobile R4 lần 1 · 15/12/2026

Đọc [00 trước](docs/roadguard/feedback/mobile-r4-20261215-1/00-DOC-TRUOC-MOBILE-R4.md), sau đó xem ba tài liệu được dẫn trong đó. Quyết định nghiệp vụ dưới đây thay ví dụ cũ nếu mâu thuẫn. Checklist 33 operationId dùng để giao việc và kiểm thử. Hợp đồng gửi thật vẫn là OpenAPI `4.1.0-fe-handoff.4` đã pin. Không sinh client từ checklist, đoán trường hoặc mã lỗi, ghi đè nguồn FE, tự bật B6 hay gọi thử bằng tài khoản khác. Mock chỉ trong kiểm thử và môi trường phát triển tách biệt.

- **CREW_INBOX** · SURVEY, MEASURE, FIELD, NORMAL chuẩn bị riêng đủ gói trước khi nhận online, lưu kích hoạt xong mới làm offline. Trước nhận cấm mở ảnh. Thứ tự OFFERED → chuẩn bị → M03 hiện chỉ kiểm bằng mock. BE cũ vẫn yêu cầu người dùng nhận trước M05/M06. Không tự nhận để tải. Mất phản hồi M03 tra M02. Đổi tối đa một lần trước nhận kể cả sau khi từ chối, thu hồi A, B chỉ nhận sau khi chuẩn bị lại. Quá hạn trước nhận cần gia hạn. Vòng NORMAL mới tải lại, không nhận lại. Dùng assignedAt cho giờ giao. M06 GET nội dung có xác thực đúng máy chủ, thử lại siêu dữ liệu một lần khi proof hết hạn, dừng nếu mất quyền. Kiểm hash trên đĩa, giữ tiến độ theo tài khoản, phân công và vòng.
- **CREW_CAPTURE** · 3–5 ảnh mỗi bộ theo lỗi, lần đi và vòng. Xác nhận sau khi kiểm tệp và chữ ký. Khóa cả bộ trước tại UI và nơi lưu kể cả sau khi khởi động lại. Cùng lần đo dùng lại bộ trước. Chỉ chụp sau khi đã xác nhận bộ trước và hoàn tất sửa. Không bổ sung sau chốt. Fast Track ghim chính sách lúc giao, đủ ngưỡng và checklist, GPS trước, giờ từ ảnh ký cuối mỗi bộ. NORMAL theo ID, trên 60 đến 120 m cảnh báo, trên 120 m giữ nháp và chặn nộp. Đồng bộ kể cả trễ sau nhận.
- **CREW_SYNC** · M07 chưa rõ kết quả thì M08 trước khi mở ảnh, mất mạng giữ chờ, chưa có biên nhận sau đối soát mới phát lại đúng khóa và nội dung. ACCEPTED bỏ qua, REJECTED chỉ đọc kèm lý do, RETRY sau khắc phục mới tạo lô và khóa mới cho dòng chờ, giữ clientResultId. Tệp trước mất sau sửa phải báo trưởng nhóm. FIELD đủ từng điểm trước M09. M10 kiểm đủ hai danh sách và vòng. Phục hồi lệnh chốt riêng, không gửi lại dòng đã nhận.
- **REPORTER** · Một lỗi mới một reportId. M14 giữ mã và phiên bản. Ảnh riêng theo tài khoản và phiên bản tệp, GPS từ CAPTURE đầu theo thứ tự chụp. Không áp số lượng ảnh Crew. Không giả ảnh đại diện, tên tuyến, KPI hoặc mã công khai.
- **DRONE_B6** · Chỉ MP4 gốc, cấm chọn SRT/GPS rời và chuyển mã. Phân trang M32. M18 sau xác minh, thay theo replacesClipId, bay bù theo legId con. Chỉ M19 complete=true xác nhận đủ phủ. Lỗi hệ thống không tự yêu cầu bay lại.
- **UPLOAD** · Đo byte, phần truyền lại, thời gian truyền, xác minh và xử lý GPS riêng. Hai lượt truyền là thử nghiệm. Giữ thứ tự ảnh và ACK máy chủ. Không ghi token, proof, URL ký, GPS hoặc ảnh thật vào log. Báo theo operationId, tách kiểm thử mock, Android và tích hợp BE.

### RoadGuard R4 (B0–B5 & mock B6 · 14/12/2026)

Nguồn chính: [r4/MOBILE/MOBILE.md](docs/roadguard/r4/MOBILE/MOBILE.md), [API-INDEX](docs/roadguard/r4/MOBILE/API-INDEX.md), [SHARED-RULES](docs/roadguard/r4/SHARED-RULES.md), [openapi.yaml](docs/roadguard/r4/MOBILE/openapi.yaml), [ui-flow.yaml](docs/roadguard/r4/MOBILE/ui-flow.yaml), [test-cases.json](docs/roadguard/r4/MOBILE/test-cases.json) (33 operations, 19 màn, 45 ca gồm `H-M01`–`H-M05`). Giữ nguyên `operationId` khi đặt tên adapter/test và tôn trọng 3 nhãn trạng thái tích hợp: `R3_BASELINE`, `BE_LOCAL_B5` (bật sau khi xác nhận đúng build/schema), `MOCK_ONLY_B6` (giữ mock cho Drone B6 cho tới khi tích hợp BE).

- **Crew (M01–M10, M25–M31, `be_post_projects_projectId_offline_sync`):** Nhận việc online (M03) và tải đủ gói M05 + ảnh tham chiếu M06 trước khi làm offline; đổi người tối đa 1 lần trước nhận (B chỉ có nút Nhận). Mỗi bộ ảnh Crew (khảo sát/đo/xác minh/trước/sau) bắt buộc **3–5 ảnh** (`< 3` hoặc `> 5` lỗi `photo_set_incomplete`; dừng thêm ở 5, chỉ thay ảnh mờ khi bộ ảnh còn mở; vòng đã nộp chỉ đọc). Ổ gà nhỏ tính `volumeM3 = lengthMm × widthMm × depthMm / 1_000_000_000` bằng tích số nguyên chính xác, gửi chuỗi đủ **9 chữ số thập phân**. M07 tách hẳn nhánh xác minh `FIELD` (`outcome`) và `NORMAL` (`round` + `verificationTargetId` từ `pointId` M05, cấm gửi cả hai). M08 đọc cả `pendingDefectIds` và `pendingVerificationTargetIds`; M10 chỉ gửi đúng `requiredResultIds` của vòng hiện hành (không cộng dòng kế thừa hay Fast Track phát sinh). NORMAL trễ vẫn nộp được; tuyến chỉ mở khóa sau W31 của Supervisor.
- **Reporter (M11–M14, M20–M24, `be_get_reports`):** 1 Report = 1 lỗi = 1 điểm GPS tại `evidence[0]` (`CAPTURE`, `0–60 m`; `60.0001 m` → `400`); khóa thứ tự chụp, không dùng thứ tự upload xong. M12 chỉ dùng `routingStatus` (`UNASSIGNED | ASSIGNED`) và ETag; yêu cầu bổ sung `supplementRequest` từ W09 hiển thị ngay qua M13 (không chờ W45), còn W45 chỉ kiểm soát tiến độ sửa chữa công khai trên M13. M14 trả lời W09 bằng ảnh đầu `CAPTURE` mới (`0–60 m`), giữ `reportId` + `If-Match` M12; bị chặn `409` sau W08.
- **Drone Operator (`MOCK_ONLY_B6` · M15–M19, M25–M29, M32 · ca 9 km `H-M05`):** Nhận một lần cho toàn chuyến (M17). Bản đồ tuyến dài vẽ **đúng 2 `LineString`/`Polyline` mở biểu diễn hai mép đường** (không fill, không đóng vòng, không bịt đầu), dịch pháp tuyến trái/phải mỗi bên `widthM / 2` (`1,5 m / 2 m / 2,5 m` cho 3 đoạn `0–2.600 / 2.600–3.400 / 3.400–9.000 m`), nội suy mượt vùng chuyển tiếp chỉ để render; khi chọn chặng chỉ làm nổi khoảng `[fromM, toM]` trên hai mép. Nút dẫn đường đưa tới điểm trên tim tại `fromM` của chặng (chỉ UI, không có trường điểm tiếp cận). M18 gắn đúng 1 clip hiện hành mỗi `legId` kèm `geometryVersion` từ M16 và ETag nhiệm vụ; sau `202` các chặng còn lại vẫn cần clip và đọc M19 để kiểm độ phủ/khoảng thiếu.

Chi tiết theo [permission matrix](docs/specs/01_Product-and-Roles/02_Actor-Client-Permission-Matrix.md), `docs/specs/02_Business-Workflows/`, screen/API matrix đúng role trong `docs/specs/06_Mobile-Expo/` và current BE guard.

## 3. Invariants kỹ thuật và dữ liệu

- Giữ Expo Router + TypeScript, Zustand, TanStack Query, expo-sqlite, các module Expo camera/location/media-library/file-system/document-picker, axios, safe-area/gesture hiện hành. Cấm Redux Toolkit/React Navigation thuần. Không tự thêm package/provider/native crypto/plugin/app config; cần approval cụ thể và native proof phù hợp.
- Root `<Stack />` luôn mount; auth/must-change-password/role guard điều hướng trong `useEffect`, entrypoint `app/index.tsx`. Route có group đầy đủ (`/(crew)/…`, `/(drone)/…`, `/(reporter)/…`, `/(auth)/…`), mapping ở `src/constants/routes.ts`. Không import ngược từ `app/_layout.tsx`, không conditional `<Redirect />` thay Stack.
- Journal durable trước POST; identity actor/environment/session/resource, body, version, Idempotency-Key bất biến. Exact replay giữ actor/body/key. Timeout/cancel giữ `UNKNOWN_OUTCOME`; logout không xóa pending; kiểm session sau mọi await/restart. Không fake ID/hash/version/ACK; task/eligibility ETag không phải RepairItem rowversion. Batch HTTP 200/local ACK không thay durable per-item receipt/readback.
- Server là authority về quyền/policy/assignment. NORMAL repairContext không thay FastTrack bootstrap; correction cần current review/intake lineage. Không runtime mock/adapter giả lấp BE gap.
- Không log token/password/OTP/signed URL/PII; không lưu private key plaintext trong SQLite/AsyncStorage. SecureStore tự nó không chứng minh EC signer/hardware-backed key.

## 4. Git, tool, fixture và artifact

- Trước edit và push: kiểm HEAD/branch, fetch `origin/main`, tracked/untracked và WIP. Gặp tracked WIP agent khác thì dừng báo, không overwrite. Giữ branch hiện tại (`main` cho task Offline này); không tự switch/reset/clean/stash, tạo clone/worktree/backup/source copy.
- Stage đường dẫn cụ thể. Commit local từng checkpoint đạt gate; push chỉ khi owner cho phép, kiểm remote không tiến lên, không force-push. Không commit APK, `.cache`, build output, `.cxx`, log QA tạm.
- BE Candidate3 chỉ đọc; đối chiếu remote develop, pin SHA, dùng `git show`/`git grep` ở repo có sẵn, không chép source BE hàng loạt. HTTP mutation chỉ trên fixture riêng được ủy quyền; không dùng assignment/demo chung, SQL hay Docker mutation nếu chưa có owner cho phép cụ thể.

### 4.1. STORAGE HYGIENE — MANDATORY

Áp dụng cho mọi task sau này.

- Đo dung lượng trống của cả ổ C và D trước khi chạy build, test hoặc tạo artifact lớn. Trước native build, kiểm thêm API host, thiết bị, native config và đường dẫn build. Nếu dung lượng không đủ, xác định phương án an toàn trước khi chạy. Không tự xóa dữ liệu để tiếp tục.
- Tái dùng fixture, cache, dependency, APK, công cụ kiểm thử và build output hiện có khi phù hợp. Gom các thay đổi liên quan vào cùng lượt build. Chỉ chạy lại build hoặc full regression khi có lý do kỹ thuật cụ thể.
- Không tạo bản sao source, ZIP, TAR, APK hoặc video khi không cần. Tránh tích tụ database, video, screenshot, log và build artifact trùng lặp. Chỉ giữ evidence cần cho nghiệm thu và truy vết. Ưu tiên giữ APK nghiệm thu mới nhất và một bản rollback đã xác minh. Không nhân bản APK cho từng thay đổi nhỏ.
- Test harness phải cô lập file tạm theo từng lượt chạy và có cơ chế cleanup khi hoàn thành, khi test FAIL hoặc khi bị gián đoạn. Khi bị dừng đột ngột, harness phải nhận diện được phần tạm còn sót của đúng lượt chạy để cleanup an toàn sau đó. Chỉ cleanup file tạm do lượt chạy tương ứng tạo ra, trong đường dẫn tạm đã xác định và được phép, sau khi xác minh không còn sử dụng.
- Ngoài file tạm đủ điều kiện ở trên, không xóa file hoặc artifact nếu chưa được owner duyệt đường dẫn cụ thể. Bảo toàn untracked và WIP, dữ liệu lịch sử, database, signed journal, media vault, pending upload, dữ liệu người dùng, backup, APK cần thiết và evidence của owner. Chỉ liệt kê artifact hết tác dụng để owner xét duyệt.
- Không tự ý tạo ổ R, mount ổ ảo hoặc chuyển dữ liệu sang ổ đĩa khác.
- Cuối mỗi task phát sinh artifact lớn, báo dung lượng trống của ổ C và D trước và sau, đường dẫn artifact mới, lý do cần giữ, dữ liệu tạm đã cleanup và các mục cần owner duyệt xóa.

### 4.2. Quy tắc commit theo đơn vị công việc

- Gộp các thay đổi phục vụ cùng một lỗi, tính năng hoặc nhóm màn hình UI vào một commit có ý nghĩa. Đặt source, regression test và worklog liên quan trong cùng commit khi cùng phạm vi và worklog được phép cập nhật. Không chia commit theo từng file hoặc bước chỉnh sửa nhỏ.
- Chỉ commit local khi đơn vị công việc đạt checkpoint ổn định, đã review diff và đạt các quality gate phù hợp ở mục 5. Tái dùng kết quả kiểm chứng còn hiệu lực theo `skills/code-review/SKILL.md`. Không chạy lại full regression chỉ để tạo commit.
- Giữ checkpoint riêng cho thay đổi quan trọng về API, security, offline, storage hoặc recovery để có thể rollback đúng phạm vi. Với Warm Minimalism, ưu tiên commit theo từng nhóm MUI hoàn chỉnh.
- Dùng Conventional Commits với loại phù hợp (`feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`). Stage theo đường dẫn cụ thể, kiểm staged diff và loại trừ WIP cùng các file ngoài phạm vi.
- Áp dụng cho các công việc tiếp theo. Giữ nguyên lịch sử commit hiện có, không squash hoặc viết lại commit đã tồn tại. Không tự push, merge, đổi branch, reset, clean, stash hoặc rebase. Không force-push.

## 5. Hoàn thành checkpoint

**Backend-first bắt buộc — owner 26/11/2026:** trước triển khai/sửa chức năng phải đọc source FE, source BE tại SHA đã pin, nghiệp vụ và API contract liên quan. Tận dụng API/workflow/permission, fixture/tài khoản QA hợp lệ, module/helper/component và Docker/emulator/tool được cấp; chi tiết thực thi tại `skills/roadguard/SKILL.md` mục 1. Không báo BE thiếu khi chưa chứng minh capability thực sự thiếu và không có phương án hợp lệ trong hệ thống hiện hành; báo cáo phải có source:line, API và chính xác phần cần bổ sung. Không tự sửa BE, bịa API, bypass bảo mật hoặc giả thành công.

Tìm root cause, sửa trong scope, kiểm lại rồi tiếp tục; không chỉ đổi text che lỗi, không để TODO cho UI lỗi trong scope implement đã giao. Không hỏi lại approval hoặc thay đổi nhỏ đã được ủy quyền. Chỉ dừng bước phụ thuộc khi thiếu contract/authority/policy/quyền tool; không dùng một blocker dừng cả task. Tự review/sửa tối đa 5 vòng trong scope; vẫn chưa đạt thì báo evidence và gate còn thiếu.

Gate theo `skills/code-review/SKILL.md`: typecheck, targeted và full regression tại checkpoint runtime, routes/permissions/preconditions, replay/isolation/recovery, receipt/readback, privacy/secret scan, diff check; UI phải có Android thực và screenshot trước/sau. Task Markdown thuần kiểm cấu trúc/link/invariants/diff, không chạy runtime regression/build chỉ để báo cáo. Khi owner giao verification cho agent khác, có thể commit local checkpoint code đã qua gate trong phạm vi được giao, ghi riêng Android/native/HTTP còn `NOT_RUN` hoặc acceptance pending; không coi đó là nghiệm thu đầy đủ. Không tự đánh dấu DONE khi còn mandatory gate thiếu.

Thực hiện **Implement → Verify → Review → Commit**, rồi chủ động tiếp tục checkpoint kế tiếp đã được owner giao; không chờ nhắc lại, không tự mở rộng scope. Nếu một phần thật sự bị chặn, bảo toàn dữ liệu và hoàn thành mọi phần độc lập còn khả thi.

## 6. Skill routing (đọc theo nhu cầu)

### Quy tắc bắt buộc cho giao diện Mobile từ 14/12/2026

- Mọi màn, sheet, bản đồ, camera và điều hướng Mobile của **tất cả vai trò** dùng [RoadGuard Mobile UI](.agents/skills/roadguard-mobile-ui/SKILL.md), [checklist](.agents/rules/mobile-ui.md) và [DESIGN](skills/DESIGN.md) cùng Superpowers và UI/UX Pro Max. Đi theo constitution → specify → clarify → plan → tasks → analyze → implement. Thiết kế mới cần bản mẫu tương tác để người dùng thử trước khi tích hợp. Quy tắc UI chung không cấp quyền nghiệp vụ giữa các vai trò.

- Trước khi thiết kế, tạo mẫu, viết hoặc sửa code giao diện, đọc và áp dụng [UI/UX Pro Max](.agents/skills/ui-ux-pro-max/SKILL.md) cùng [DESIGN.md](skills/DESIGN.md). Quy tắc này áp dụng cho mọi vai trò Mobile và cả các phiên Codex tiếp theo. Chọn thêm skill chuyên biệt theo bảng dưới. Không áp dụng máy móc màu, phông hay thư viện do công cụ tìm kiếm gợi ý.
- Xác định tác vụ chính, trạng thái dữ liệu, thành phần sẵn có và thứ tự đọc. Kiểm tra phản hồi khi nhấn, vùng chạm từ 48 dp, nhãn cho icon, chữ tiếng Việt dài, tương phản, bàn phím, cuộn và khoảng đệm thanh dưới. Ghi kết quả kiểm tra và giới hạn thực tế khi bàn giao.
- Đợt [Crew Home và Công việc](docs/superpowers/specs/2026-12-14-crew-home-tasks-design.md) dùng màu Web Hoàng Hải theo [nguyên tắc đã ghi](docs/superpowers/constitution.md). Chỉ kiểm giao diện Chrome ở chiều rộng **390 CSS px**, sáng và tối. Không chạy máy ảo. Phạm vi kiểm tra này thay yêu cầu đa chiều rộng và ảnh Android của đợt này. Không suy ra nghiệm thu native.
- [Task 1 Crew](docs/superpowers/plans/2026-12-14-crew-home-tasks.md) đã qua mốc đổi model và được duyệt về thiết kế tại `1b35a5a`. Đây là lịch sử của đợt Crew. Không lặp yêu cầu đổi model trong phiên sau. Mẫu mới của các vai trò khác tiếp tục theo quy trình tại đầu file.
- Dùng Playwright MCP (`roadguard-playwright`) để thao tác và chụp màn hình, Chrome DevTools MCP (`roadguard-chrome-devtools`) để kiểm bố cục, console và request. Hai phiên Chrome độc lập, mở cùng URL cục bộ và đặt cùng trạng thái trước khi đối chiếu. Không dùng hồ sơ trình duyệt cá nhân, dữ liệu thật hoặc bỏ qua kiểm tra phiên để xem mẫu.

| Task | Nguồn cần đọc |
|---|---|
| API/logic/nghiệp vụ | AGENTS + `docs/roadguard/CURRENT.md` + `skills/roadguard/SKILL.md` + contract/source đúng operation |
| Sửa hoặc kiểm thử/review UI | AGENTS + phần liên quan `skills/DESIGN.md`; bắt buộc UI/UX Pro Max, thêm skill chuyên biệt nếu cần và roadguard nếu chạm nghiệp vụ |
| Visual direction/hierarchy/targeted UX | `.agents/skills/ui-ux-pro-max/SKILL.md`; lọc kết quả theo mobile và nhận diện RoadGuard |
| Tokens/shared components/consistency audit | `.agents/skills/expo-design-system/SKILL.md`; giữ `src/design-tokens.ts` là nguồn duy nhất |
| Native layout/controls/safe area/keyboard/accessibility | `.agents/skills/expo-native-ui/SKILL.md`; Android-first, component/package hiện có |
| Performance/list/animation/render/native/RN patterns | AGENTS + `.agents/skills/vercel-react-native-skills/SKILL.md` và rule đúng vấn đề; không mặc định đọc compiled AGENTS/all rules |
| Review/commit gate | AGENTS + `skills/code-review/SKILL.md` + diff/source đúng scope |
| Redesign | Chỉ khi owner giao rõ scope; audit mặc định read-only, Pro Max cho hướng hình ảnh + Expo Design System cho consistency; duyệt trước sửa bố cục lớn |
| Build | Build instructions và evidence đúng môi trường; không chạy build nếu task cấm |

Ba skill UI mới ở `.agents/skills/` là bản local đã pin, khác Expo plugin marketplace hiện có. Plugin dùng theo nhu cầu (`building-native-ui`, motion: `references/animations.md`); không giả định skill local đã cài trong plugin, không copy plugin vào repo hay sửa global skill/IDE. Không nạp cả bộ skill cho mọi task UI. External skill không đè owner/canonical/BE/design tokens; nguồn/hash tại `.agents/skills/SOURCES.md`. Các tài liệu lịch sử `skills/vibe-guard/`, `skills/BOOTSTRAP_PROMPT.md` và `docs/design/2026-11-19-roadguard-industrial-premium.md` đã được loại bỏ để dùng thống nhất bộ chuẩn 14/12/2026. Giữ specs/worklogs/references; chỉ đọc đúng role/operation/checkpoint.
