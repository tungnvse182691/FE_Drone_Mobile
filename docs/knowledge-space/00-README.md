# Knowledge Space — RoadGuard Mobile (Expo / React Native)

> Tài liệu tập trung dành cho thành viên nhóm, developer mới, tester, nhóm trưởng, chuẩn bị bảo vệ đồ án và AI coding agent tiếp nhận repository **FE Mobile (`com.hoanghai.roadguard`)**.

## Thông tin baseline & nguồn sự thật

| Trường | Giá trị |
| :--- | :--- |
| **Ngày cập nhật** | `2026-12-01` |
| **FE Mobile xuất bản** | GitHub `main`, baseline mã ứng dụng `64e2c926592b4b4715a80811737db83edfc0c2f2`. Commit bàn giao thêm đúng 10 tài liệu Knowledge Space. |
| **Baseline rà soát local** | `ab177fc` là mốc triển khai local trước checkpoint probe `40c0de4`. RF-03 còn thay đổi chưa commit. Android 9 đang chờ nghiệm thu trên OPPO. |
| **Backend baseline** | Snapshot `RoadGuardSystem` tại `57f5e284ce8b38fb036c92e909b99d10fdc4c376`, dùng để đối chiếu source và đọc evidence Docker. `origin/develop` được ghi nhận tại preflight là `b969cf4`. |
| **Phạm vi đã đối chiếu** | Source FE Mobile (`app/`, `src/`, `modules/roadguard-offline-crypto/`, `plugins/`, `app.json`, `package.json`), tài liệu canonical Mobile (`docs/specs/06_Mobile-Expo/`), worklogs gần nhất (`docs/worklogs/`), và source Backend offline/auth/workflow liên quan |
| **Trạng thái native acceptance** | `NATIVE_ACCEPTANCE_VERIFIED = false` ([modules/roadguard-offline-crypto/index.ts](../../modules/roadguard-offline-crypto/index.ts)) |
| **Quy tắc quản trị gốc** | [AGENTS.md](../../AGENTS.md) · [skills/roadguard/SKILL.md](../../skills/roadguard/SKILL.md) |

> **Nguyên tắc vàng:** Không dùng tài liệu lịch sử hoặc WIP chưa hoàn tất để khẳng định trạng thái đã nghiệm thu. Mọi kết luận trạng thái trong Knowledge Space đều gắn nhãn minh bạch bên dưới.

---

## Quy ước nhãn trạng thái

| Nhãn | Ý nghĩa |
| :--- | :--- |
| `SOURCE_VERIFIED` | Đã đối chiếu mã nguồn hoặc contract tại SHA nêu rõ. |
| `HOST_TEST_VERIFIED` | Đã chạy kiểm chứng trên host, ví dụ Node, JVM hoặc .NET. |
| `RUNTIME_VERIFIED` | Đã kiểm chứng thực thi trên môi trường runtime thật (Android emulator/thiết bị + Metro + Docker Backend) và có evidence/worklog |
| `IN_PROGRESS` | Đang triển khai (WIP), chưa hoàn tất kiểm chứng/chưa merge |
| `NOT_RUN` | Chưa thực thi kiểm chứng ở phiên bản hiện hành |
| `NOT_VERIFIED` | Chưa đủ bằng chứng thực thi hoặc phụ thuộc runtime probe |
| `OUT_OF_SCOPE` | Nằm ngoài phạm vi Mobile hoặc ngoài phạm vi nghiệm thu hiện tại |
| `HISTORICAL` | Tài liệu/artifact lịch sử chỉ để truy vết, không cấp quyền production |

---

## Danh mục tài liệu & thứ tự đọc khuyến nghị

| # | Tài liệu | Nội dung chính | Đối tượng chính |
| :---: | :--- | :--- | :--- |
| 01 | [01-project-overview.md](01-project-overview.md) | Mục tiêu RoadGuard, phạm vi Mobile, 3 vai trò, quan hệ Web/BE/AI, công nghệ thực tế | Mọi thành viên, bảo vệ đồ án |
| 02 | [02-mobile-architecture.md](02-mobile-architecture.md) | Expo Router, React Native, Zustand, API client, Auth, Native modules, SQLCipher, cấu trúc thư mục, ranh giới FE/BE | Developer mới, AI agent |
| 03 | [03-business-workflows.md](03-business-workflows.md) | Nghiệp vụ chi tiết Reporter, Drone Operator, Repair Crew (FIELD / NORMAL / Fast Track), giao điểm PM & Supervisor | Developer, Tester, Bảo vệ đồ án |
| 04 | [04-screen-api-mapping.md](04-screen-api-mapping.md) | Bản đồ Màn hình ↔ Route ↔ File source ↔ Role ↔ API ID ↔ Endpoint ↔ Contract/Guard | Developer, Tester |
| 05 | [05-offline-and-sync.md](05-offline-and-sync.md) | Local draft, Offline session, Device registration, Snapshot, Signed sync, Durable journal, Upload recovery, Time Anchor, NORMAL closeout, giới hạn 42A | Developer, Tester, AI agent |
| 06 | [06-security-and-local-storage.md](06-security-and-local-storage.md) | SecureStore, SQLCipher, Android Keystore, Media Vault, ECDSA/ECDH, binding, vòng đời khóa, tương thích Android 9 vs 12+, cách ly Production/QA | Developer, Bảo vệ đồ án, Security review |
| 07 | [07-development-environment.md](07-development-environment.md) | Cài đặt môi trường, Docker sandbox, Metro, Expo Dev Client, Emulator, thiết bị Android thật (ADB/scrcpy), cấu hình host/port, Storage Hygiene | Developer mới, Tester |
| 08 | [08-testing-and-acceptance.md](08-testing-and-acceptance.md) | TypeScript, targeted test, full regression, Android smoke, native probe, E2E Docker thật, evidence/worklog, phân biệt source vs runtime | Tester, Nhóm trưởng, AI agent |
| 09 | [09-current-status.md](09-current-status.md) | Trạng thái tính đến `2026-12-01`: đã làm, đã nghiệm thu, chưa nghiệm thu, giới hạn, WIP hiện tại, bước tiếp theo | Nhóm trưởng, Toàn nhóm |

---

## Lộ trình đọc nhanh theo vai trò

- **Nhóm trưởng / Chuẩn bị bảo vệ:** `00-README` → `01-project-overview` → `03-business-workflows` → `06-security-and-local-storage` → `09-current-status`.
- **Developer mới / AI coding agent:** `AGENTS.md` → `00-README` → `02-mobile-architecture` → `04-screen-api-mapping` → `05-offline-and-sync` → `07-development-environment`.
- **Tester / QA:** `01-project-overview` → `03-business-workflows` → `04-screen-api-mapping` → `07-development-environment` → `08-testing-and-acceptance` → `09-current-status`.

## Tài liệu tham chiếu liên quan trong repository

- Quản trị & quy tắc tác nghiệp: [AGENTS.md](../../AGENTS.md)
- Spec tổng quan Mobile Expo: [docs/specs/06_Mobile-Expo/README.md](../specs/06_Mobile-Expo/README.md)
- Ma trận màn hình/API theo vai trò:
  - [Reporter Screen-API Matrix](../specs/06_Mobile-Expo/Reporter/01_Reporter-Screen-API-Matrix.md)
  - [Operator Screen-API Matrix](../specs/06_Mobile-Expo/Operator/01_Operator-Screen-API-Matrix.md)
  - [Crew Screen-API Matrix](../specs/06_Mobile-Expo/Crew/01_Crew-Screen-API-Matrix.md)
- Nhật ký nghiệm thu gần nhất: [docs/worklogs/](../worklogs/)
