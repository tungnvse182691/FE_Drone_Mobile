# AGENTS.md — RoadGuard Mobile

Entrypoint cho mọi agent. Chỉ đọc thêm nguồn đúng task; không nạp toàn bộ specs, worklogs hoặc skill references.

**Dùng Superpowers cho mọi nhiệm vụ Mobile.** Bắt đầu bằng `superpowers:using-superpowers`, áp dụng skill phù hợp với bước đang thực hiện và dùng `superpowers:verification-before-completion` trước bàn giao. Đối chiếu finding với source, hợp đồng và phạm vi Owner đã duyệt.

## Bắt đầu một màn Mobile

Dùng [Crew tại `1b35a5a`](docs/design/crew-390/reference/README.md) làm mẫu chung cho Crew, Operator, Reporter và Auth. Giữ giao diện hiện hành đã được Owner duyệt khi chỉ sửa nghiệp vụ.

1. Mở [RoadGuard Mobile UI](.agents/skills/roadguard-mobile-ui/SKILL.md), [DESIGN mục 1A–1C](skills/DESIGN.md) và ảnh mẫu gần nhất. Dùng UI/UX Pro Max trong phạm vi việc UI. Áp dụng [checklist Mobile](.agents/rules/mobile-ui.md) theo vai trò.
2. Với màn hoặc bố cục mới, dùng [phiếu màn hình](.agents/skills/roadguard-mobile-ui/assets/screen.md) và [layout 390 CSS px](docs/design/shared-390/LAYOUT-GUIDE.md). Preview mới dùng `roadguard-390.css` và `roadguard-shell.js`. Kiểm Chrome sáng/tối trước khi duyệt thiết kế mới. Tách kiểm preview, HTTP và Android trong báo cáo.
3. Đối chiếu [chỉ mục API Mobile](.agents/skills/roadguard-mobile-ui/references/api.md) và hợp đồng hiện hành. Mỗi nút, nhãn và số có nguồn đúng vai trò. Fixture, nhãn mô phỏng và công cụ giả GPS chỉ dùng trong preview/test.

## 1. Authority và phạm vi

Áp dụng [canonical governance](docs/specs/00_Governance/01_Authority-and-Source-of-Truth.md):

| Trục | Authority |
|---|---|
| Business | Quyết định owner mới nhất có scope/ngày/nguồn + canonical governance |
| Implementation | OpenAPI và overrides Đợt 06 cho hợp đồng R4 hiện hành, đối chiếu controller/DTO/service/repository/guard BE tại SHA đã pin và HTTP được ủy quyền |
| Verification | Lệnh thực thi, SHA, môi trường, output và giới hạn; logic/HTTP/native/Android là các trục riêng |
| Lịch sử | Scaffold, mock, worklog/spec cũ chỉ để truy vết, không cấp production authority |

Canonical 17_10 đè tài liệu lịch sử (`14-9/`, `22_9/`, `27_9_V3`, `28_9`, spec v1/v2), không đè quyết định owner hiện hành, governance, current BE hoặc executed evidence. Owner khác source: ghi EXPECTED/ACTUAL + `PRODUCT_SOURCE_GAP`. Thiếu wire/guard: `BE_CONTRACT_GAP`; thiếu discovery: `BE_DISCOVERY_GAP`; thiếu fixture: `BE_FIXTURE_BLOCKED`. Fail closed bước phụ thuộc, tiếp tục phần độc lập an toàn.

**R4 ONLY.** Chuẩn Mobile là `anh-new@2b31f5eeae41f61b316e2b83da43b598174edd04` cùng các quyết định Owner đã duyệt. Đối chiếu thay đổi bằng bộ `D:/Do_AN_Drone/New_15_12/ROADGUARD-WEB-MOBILE-DOT-06-IMPLEMENT`. Đọc `01-QUYET-DINH-VA-API.md`, Mobile/Web OpenAPI, API-INDEX, ui-flow, kịch bản FE và overrides liên quan. Các nhãn QA hoặc mock trong handoff mô tả bằng chứng, không cấp quyền và không khóa nghiệp vụ ở FE. Chọn lọc tối ưu từ main khi có lợi và giữ đúng đối tượng, phiên, quyền và nguồn dữ liệu R4. Bảo toàn hồ sơ lịch sử và dữ liệu đã ký ở định dạng gốc.

Catalog 241 operations / 223 paths / 357 schemas / 47 controllers là snapshot Phase2C 15/10/2026 tại `36c3a1d273f17dd29b816136ae0182a821fd79e4`, không phải số lượng hiện hành. Inventory mới phải có method/path/actor/status/SHA/delta; không tự đổi thành 260.

Agent thực hiện đúng nhiệm vụ, phạm vi, quyền hạn và chế độ owner cấp trong prompt, gồm quyền sửa code/UI, build APK, kiểm thử Android và điều kiện bàn giao. `IMPLEMENT_AND_SELF_REVIEW` chỉ sửa trong allowlist được giao; review độc lập mặc định `AUDIT_READ_ONLY` (chỉ đọc/search/git show/báo trong chat; không sửa source, worklog, fixture, index hay commit). Ngoài scope: báo file/lý do/tác động trước khi sửa. Worklog chỉ ghi khi task cho phép, attribution đúng mode/reviewer/SHA/evidence.

## 2. Invariants sản phẩm

- **Bê tông Hoàng Hải** — Công ty TNHH Xây dựng Bê tông Hoàng Hải; package `com.hoanghai.roadguard`, scheme `roadguard`, email nội bộ `@hoanghai.vn`. Bỏ Cát Tường/`com.cattuong`/`@cattuong.vn`/`CT-`; không tự chế prefix `HH-`.
- Mobile chỉ có `REPAIR_CREW` (`(crew)`), `DRONE_OPERATOR` (`(drone)`), `REPORTER` (`(reporter)`). PM/Supervisor thuộc Web; bản mobile lịch sử tại `8df1740` không cấp quyền hiện hành. Wire→local role phải qua adapter. Reporter đăng ký email + password + OTP, không tự thêm tracking công khai.
- Crew dùng M01–M10. Tải và xác minh đủ M05/M06 trước M03 online. M03 chưa rõ kết quả đối soát M02 trước khi phục hồi, giữ nguyên lệnh và khóa khi phát lại. Mỗi bộ ảnh Crew có 3–5 tệp theo nghiệp vụ. Xác nhận để khóa BEFORE trước khi chụp AFTER. Fast Track dùng chính sách đã ghim trong gói, dữ kiện thật và quyền BE. `MEASURE_ONLY` chỉ đo. PM duyệt từng kết quả bằng W23. Đợt chỉ Fast Track do Supervisor xác nhận một lần bằng W31 sau W25/W26. NORMAL theo vòng M10, W30, W31.
- Crew gửi nguồn ký qua Capture V3 rồi đối chiếu biên nhận để gọi M31 và M30. Khi M07 chưa rõ kết quả, tra M08 đúng assignment, round và batch. Giữ `clientResultId` khi tạo lô mới cho dòng có RETRY đủ điều kiện. Giữ ACCEPTED và REJECTED theo biên nhận máy chủ. Đối soát lệnh M09/M10 riêng.
- Operator dùng B6 qua M15–M19 và M32. M25–M29 truyền MP4 gốc đã ghép đúng `uploadTargetId` và `legId` từ M16. `REPLACE_VIDEO` giữ `replacesClipId`, bay bù dùng chặng con BE cấp. Đọc kết quả độ phủ từ M19. Bản đồ vẽ hai mép mở theo `widthM/2` và dùng lý trình, dải từ API.
- Reporter dùng M11–M14 và M20–M24. Mỗi lỗi mới có một Report, GPS chính lấy từ ảnh CAPTURE đầu tiên theo thứ tự chụp. Nhãn hiện hành lấy từ `publicStatus` của đúng Report, thiếu thì hiện “Chưa xác định”. W09 là yêu cầu bổ sung riêng từ M13. M14 giữ reportId và If-Match của M12. Ảnh hoàn công lấy từ `afterPhotoIds` của đúng Report qua DownloadReporterEvidence, JPEG đã làm sạch metadata. W31 tự công bố theo quyền từng Report. W45 chỉ dành công bố lịch sử đủ điều kiện.
- UD-06: UI `app/` không input/render tiền, dự toán, kinh phí hoặc định mức/tiêu hao vật tư. Dùng **phương án kỹ thuật + kích thước thực tế (m²/cm/m) + thời hạn**.
- BTXM theo TCVN 10380:2014 (dày 18–22cm, tấm 3.5m × 5.0m); cấm asphalt/LiDAR. Khảo sát 4K RGB + DSM/OpenDroneMap. Pilot ĐH.05, Bình Chánh: Vĩnh Lộc B, Cầu Bà Lát Km01+850, Tân Kiên Km03+100; không biến pilot thành dữ liệu runtime giả.
- Nguồn danh mục lỗi và chính sách là BE theo phiên bản hợp đồng. W01 trả danh mục đang hoạt động cho PM/Supervisor. Nhãn dữ liệu lịch sử giữ theo nguồn của hồ sơ.
- GeoJSON/WGS84 wire `[lon, lat]`. Bản đồ theo đúng nhiệm vụ và vai trò. Crew dẫn đường đến điểm được giao, Operator đến tuyến hoặc chặng B6, Reporter xem GPS của mình hoặc của Report đang mở.

Chi tiết theo [permission matrix](docs/specs/01_Product-and-Roles/02_Actor-Client-Permission-Matrix.md), `docs/specs/02_Business-Workflows/`, screen/API matrix đúng role trong `docs/specs/06_Mobile-Expo/` và current BE guard.

## 3. Invariants kỹ thuật và dữ liệu

- Giữ Expo Router + TypeScript, Zustand, TanStack Query, expo-sqlite, các module Expo camera/location/media-library/file-system/document-picker, axios, safe-area/gesture hiện hành. Cấm Redux Toolkit/React Navigation thuần. Không tự thêm package/provider/native crypto/plugin/app config; cần approval cụ thể và native proof phù hợp.
- Root `<Stack />` luôn mount; auth/must-change-password/role guard điều hướng trong `useEffect`, entrypoint `app/index.tsx`. Route có group đầy đủ (`/(crew)/…`, `/(drone)/…`, `/(reporter)/…`, `/(auth)/…`), mapping ở `src/constants/routes.ts`. Không import ngược từ `app/_layout.tsx`, không conditional `<Redirect />` thay Stack.
- Journal durable trước POST; identity actor/environment/session/resource, body, version, Idempotency-Key bất biến. Exact replay giữ actor/body/key. Timeout/cancel giữ `UNKNOWN_OUTCOME`; logout không xóa pending; kiểm session sau mọi await/restart. Dùng ETag đúng resource và kiểm biên nhận từng dòng hoặc readback đã xác minh.
- Server là authority về quyền/policy/assignment. Kiểm vòng, snapshot và lineage của kết quả trước khi làm lại. Giữ SQLite/SQLCipher, MediaVault, native keys và reader lịch sử. Không dùng runtime mock để lấp BE gap.
- Không log token/password/OTP/signed URL/PII; không lưu private key plaintext trong SQLite/AsyncStorage. SecureStore tự nó không chứng minh EC signer/hardware-backed key.

## 4. Git, tool, fixture và artifact

- Trước edit và push: kiểm HEAD/branch, fetch `origin/main`, tracked/untracked và WIP. Gặp tracked WIP agent khác thì dừng báo, không overwrite. Giữ branch của nhiệm vụ; không tự switch/reset/clean/stash, tạo clone/worktree/backup/source copy.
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

| Task | Nguồn cần đọc |
|---|---|
| API/logic/nghiệp vụ | AGENTS + `skills/roadguard/SKILL.md` + contract/source đúng operation |
| Sửa hoặc kiểm thử/review UI | AGENTS + RoadGuard Mobile UI + UI/UX Pro Max + phần liên quan `skills/DESIGN.md` và checklist Mobile; thêm roadguard nếu chạm nghiệp vụ |
| Visual direction/hierarchy/targeted UX | `.agents/skills/ui-ux-pro-max/SKILL.md`; lọc kết quả theo mobile và nhận diện RoadGuard |
| Tokens/shared components/consistency audit | `.agents/skills/expo-design-system/SKILL.md`; giữ `src/design-tokens.ts` là nguồn duy nhất |
| Native layout/controls/safe area/keyboard/accessibility | `.agents/skills/expo-native-ui/SKILL.md`; Android-first, component/package hiện có |
| Performance/list/animation/render/native/RN patterns | AGENTS + `.agents/skills/vercel-react-native-skills/SKILL.md` và rule đúng vấn đề; không mặc định đọc compiled AGENTS/all rules |
| Review/commit gate | AGENTS + `skills/code-review/SKILL.md` + diff/source đúng scope |
| Redesign | Chỉ khi owner giao rõ scope; audit mặc định read-only, Pro Max cho hướng hình ảnh + Expo Design System cho consistency; duyệt trước sửa bố cục lớn |
| Build | Build instructions và evidence đúng môi trường; không chạy build nếu task cấm |

Ba skill UI mới ở `.agents/skills/` là bản local đã pin, khác Expo plugin marketplace hiện có. Plugin dùng theo nhu cầu (`building-native-ui`, motion: `references/animations.md`); không giả định skill local đã cài trong plugin, không copy plugin vào repo hay sửa global skill/IDE. Không nạp cả bộ skill cho mọi task UI. External skill không đè owner/canonical/BE/design tokens; nguồn/hash tại `.agents/skills/SOURCES.md`. `vibe-guard` chỉ historical reference, đã tích hợp vào roadguard, không kích hoạt đồng thời. `skills/BOOTSTRAP_PROMPT.md` là historical scaffold, không mandatory reading. Giữ specs/worklogs/references; chỉ đọc đúng role/operation/checkpoint.
