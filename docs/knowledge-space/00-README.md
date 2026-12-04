# Knowledge Space — RoadGuard Mobile

Tài liệu cho nhóm trưởng, developer, tester, giảng viên và AI coding agent tiếp nhận FE Mobile `com.hoanghai.roadguard`. Cập nhật ngày **05/12/2026**: chốt Cinematic Login, logo Reporter, regression và trạng thái video theo task closeout đã được owner duyệt; giữ 10 tài liệu hiện có.

## 1. Baseline và authority

| Mốc | SHA / môi trường | Ý nghĩa và giới hạn |
| --- | --- | --- |
| FE source checkpoint của đợt xuất bản | `e211b9b`, `main` | Gồm chín commit Crew/Operator từ `f009467` đến `67e5eaa`, Login `930097f`, test/hygiene `552bb9c` và logo Reporter `e211b9b`. Cinematic Login đã commit đủ source/assets/tests. Ref remote trước đợt push là `a382e1c`; commit docs tiếp theo không thay source ứng dụng. SHA GitHub thực tế phải đối chiếu bằng fetch/ls-remote, không suy từ preview Metro. |
| BE local | `3886427274263c0531af23291e01d7154faa08a8` | Đã chứa OTP upstream `3c29e1f`; không cần merge lại phần này. |
| BE Docker sandbox | `develop-3886427`, source SHA như BE local | Runtime đã được xác nhận trong worklog OTP và Operator; API 18181, SQL Server, MinIO, Mailpit. Không đồng nghĩa đang chạy GitHub develop mới nhất. |
| GitHub BE develop | `c7f5c72191075b90b11712d1c3649c79ba816dcb` | Fetch read-only ngày 04/12. So với mốc audit `e86d198`, commit mới chỉ định dạng initializer tiến trình xử lý video; không có delta hành vi tại commit đó. |
| GitHub BE deploy | `074ee5984d23909ede7f93cbd2ae27afad000d51` | Ref đọc được sau fetch ngày 04/12; khác mốc audit `a54bbc9`. Không dùng tên branch để suy là runtime mới nhất. DTO OTP ở ref này chưa có `expiresAt`. |
| Ubuntu theo bàn giao 03/12 | `54e74bee52da5629c4cb3737a79c720bfa4ea441` | Mốc tài liệu bàn giao, **NOT_VERIFIED** đối với SHA đang phục vụ thực tế. Không truy cập/chuyển endpoint trong task docs. |
| Native production | `NATIVE_ACCEPTANCE_VERIFIED=false` | Giữ gate tại [bridge native](../../modules/roadguard-offline-crypto/index.ts). Android 9 font/icon và QA signer không mở gate này. |

Các SHA BE là những trục độc lập. Source remote không chứng minh đã deploy; worklog HTTP/Android chỉ chứng minh đúng build, môi trường và fixture đã chạy. [Contract và delta](04-screen-api-mapping.md), [môi trường/APK](07-development-environment.md), [evidence](08-testing-and-acceptance.md).

Authority theo [canonical governance](../specs/00_Governance/01_Authority-and-Source-of-Truth.md):

- **Business:** quyết định owner mới nhất có phạm vi/ngày/nguồn và governance.
- **Implementation:** controller/DTO/service/repository/guard BE tại SHA đã pin và HTTP contract được ủy quyền; FE phản ánh đúng quyền server.
- **Verification:** lệnh, SHA, môi trường, output và giới hạn. Source, logic, HTTP, Android và native là các trục riêng.
- **Lịch sử:** scaffold/mock/spec/worklog cũ để truy vết, không cấp authority production. Canonical 17_10 không đè quyết định owner hiện hành hoặc executed evidence.

Nếu owner và implementation khác nhau, ghi EXPECTED/ACTUAL + `PRODUCT_SOURCE_GAP`. Thiếu wire/guard dùng `BE_CONTRACT_GAP`; thiếu discovery dùng `BE_DISCOVERY_GAP`; thiếu fixture dùng `BE_FIXTURE_BLOCKED`. Dừng bước phụ thuộc và tiếp tục phần độc lập an toàn. Catalog 241 operations / 223 paths / 357 schemas / 47 controllers là snapshot 15/10 tại `36c3a1d`, không phải inventory hiện hành.

## 2. Nhãn kiểm chứng thống nhất

| Nhãn | Chỉ chứng minh |
| --- | --- |
| `SOURCE_VERIFIED` | Source/contract đã được đối chiếu tại mốc ghi rõ. |
| `LOGIC_TESTED` | Logic và fixture host đã chạy; không thay HTTP/native/Android. |
| `HOST_TEST_VERIFIED` | TypeScript, Node/JVM/.NET hoặc kiểm chứng host trong phạm vi đã ghi. |
| `HTTP_VERIFIED` | Request thật, actor/fixture, status và receipt/readback tương ứng. |
| `ANDROID_E2E_VERIFIED` | Ca thực thi trên Android đã ghi build/source, API level, môi trường và evidence. Emulator và thiết bị thật phải ghi riêng. |
| `NOT_VERIFIED` | Chưa đủ bằng chứng để kết luận. |
| `NOT_RUN` | Chưa thực thi ca kiểm chứng ở mốc được nêu. |
| `OUT_OF_SCOPE` | Ngoài quyền hoặc phạm vi nghiệm thu hiện hành. |

“WIP” mô tả thay đổi chưa commit; “lịch sử” chỉ thời điểm của evidence, không thay nhãn kiểm chứng. Không dùng một nhãn runtime chung để suy tất cả các tầng đều PASS. `LOCAL_SAVED ≠ SENT ≠ FILE_VERIFIED ≠ WORK_FINISHED ≠ PM_ACCEPTED ≠ PUBLISHED`.

## 3. Danh mục và lộ trình đọc

| File | Nội dung | Người đọc chính |
| --- | --- | --- |
| [01 — Tổng quan](01-project-overview.md) | Sản phẩm, ba role Mobile, Web/BE/AI, capability và stack | Mọi thành viên |
| [02 — Kiến trúc](02-mobile-architecture.md) | Router/state/API/native, Design System, Adaptive UI | Developer, AI agent |
| [03 — Nghiệp vụ](03-business-workflows.md) | Auth/recovery, Reporter, Operator, Crew, authority và trạng thái | Developer, tester |
| [04 — Screen/API](04-screen-api-mapping.md) | Đủ 40 route, API/method/path/actor/precondition và delta BE | Developer, tester |
| [05 — Offline](05-offline-and-sync.md) | Crew signed offline; Operator cache/draft/manual resume riêng | Developer, tester |
| [06 — Security](06-security-and-local-storage.md) | SQLCipher, MediaVault, key lifecycle, QA/production, Android 9 | Developer, reviewer |
| [07 — Môi trường](07-development-environment.md) | Docker/Metro/ADB, endpoint, APK inventory, build và tài nguyên | Developer, tester |
| [08 — Nghiệm thu](08-testing-and-acceptance.md) | Kết quả theo SHA/môi trường, worklog/artifact, gate còn thiếu | Tester, nhóm trưởng |
| [09 — Trạng thái](09-current-status.md) | WIP, backlog thực sự, blocker và thứ tự tiếp theo | Nhóm trưởng, toàn nhóm |

- Nhóm trưởng/giảng viên: 00 → 01 → 03 → 08 → 09.
- Developer/AI: [AGENTS](../../AGENTS.md) → 00 → 02 → 04 → 05 → 06 → 07.
- Tester: 00 → 03 → 04 → 07 → 08 → 09.

## 4. Nguồn và cách sử dụng

[AGENTS.md](../../AGENTS.md), [RoadGuard skill](../../skills/roadguard/SKILL.md), [DESIGN](../../skills/DESIGN.md), [review gate](../../skills/code-review/SKILL.md), [spec Mobile](../specs/06_Mobile-Expo/README.md) và ma trận [Reporter](../specs/06_Mobile-Expo/Reporter/01_Reporter-Screen-API-Matrix.md), [Operator](../specs/06_Mobile-Expo/Operator/01_Operator-Screen-API-Matrix.md), [Crew](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md) là điểm vào theo phạm vi; không nạp toàn bộ lịch sử.

Evidence tập trung tại **08**, backlog tại **09**. Các ảnh/JSON/TAP trong `.cache` chỉ lưu local, không có trên GitHub; bộ này ghi tên artifact và dẫn worklog đã commit để truy vết, không tạo link giả hoặc commit cache. Master Spec Warm Minimalism nằm ngoài repo: quyết định phù hợp source được tóm tắt tại 02, không phụ thuộc đường dẫn cá nhân.
