# Knowledge Space — RoadGuard Mobile

Tài liệu cho nhóm trưởng, developer, tester, giảng viên và AI coding agent tiếp nhận FE Mobile `com.hoanghai.roadguard`. Cập nhật ngày **14/12/2026**: đồng bộ Knowledge Space với FE `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9` và BE upstream `355e70daf2a347d752fe239c65403ea6c8379d02`; giữ 10 tài liệu hiện có.

## 1. Baseline và authority

| Mốc | SHA / môi trường | Ý nghĩa và giới hạn |
| --- | --- | --- |
| FE source checkpoint hiện hành | `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9`, `main` | HEAD và `origin/main` trùng nhau, ahead 0 / behind 0 tại ngày 14/12/2026. Bao gồm các checkpoint Crew, Operator và Reporter đã commit đến BottomNav Reporter. Đây là source checkpoint, không tự chứng minh Android hoặc HTTP acceptance. |
| BE local | `be3e32238db585e400add56a31eda472438b738f`, `develop` | Local BE phân kỳ, ahead 28 / behind 60 so với upstream tham chiếu. Không dùng local này làm contract authority cho Knowledge Space. |
| BE upstream contract | `355e70daf2a347d752fe239c65403ea6c8379d02`, `develop` | Mốc source BE được pin để đối chiếu implementation/contract. Source không chứng minh deployment runtime đang phục vụ. |
| GitHub FE main | `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9` | Remote đã đối chiếu bằng `git fetch origin main`; không có commit chưa push tại checkpoint này. |
| Ubuntu/runtime | Chưa pin trong task docs | Không restart hoặc truy cập runtime trong lượt cập nhật này. Mọi kết luận HTTP/Android phải dùng evidence riêng có SHA, build, fixture và môi trường. |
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
| `NOT_MEASURED` | Chưa có số đo phù hợp cho kết luận định lượng ở checkpoint hiện hành. |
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


## Cập nhật Knowledge Space — 14/12/2026

- **Crew:** source đã có đường mở chi tiết theo API-080, tái sử dụng request/focus và bounded safety reads. Đây là `SOURCE_VERIFIED` và `LOGIC_TESTED` theo source/worklog. Giảm GET và thời gian mở trên Samsung hiện là `NOT_MEASURED`, chưa có trace HTTP thiết bị chứng minh.
- **Operator:** custody, SHA-256/source recheck, byte-range, signed URL, journal/ETag, retry/resume, Complete và VERIFIED vẫn là luồng hiện hành. Worker pool thử nghiệm được giới hạn trong Dev Client theo `EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS`; release và nhánh không hỗ trợ parallel reads vẫn về mode 1. Mode 3 chưa có Android acceptance.
- **Reporter:** API-210/API-218 dùng binary streaming/chunked write vào cache riêng tư tại `589fd8f`; `7e9a17a` bảo đảm `await File.write()`. Camera, Photo Viewer và BottomNav đã có source checkpoint lần lượt `3301467`, `bef6c70`, `5c8bcbe`. Binary path chưa được gọi là `PERFORMANCE_FIXED` do timing Samsung còn biến thiên.
- **Auth:** expiry OTP, resend cooldown, rate limit, session guard và recovery vẫn theo contract hiện hành. Process death chưa có exact replay recovery cho registration context đang giữ trong RAM.
- **Evidence:** `HOST_TEST_VERIFIED`, `SOURCE_VERIFIED`, `LOGIC_TESTED`, `HTTP_VERIFIED`, `ANDROID_E2E_VERIFIED`, `NOT_RUN`, `NOT_MEASURED`, `NOT_VERIFIED` và `OUT_OF_SCOPE` phải ghi theo đúng checkpoint. Không dùng full regression cũ làm PASS cho HEAD sau BottomNav.
