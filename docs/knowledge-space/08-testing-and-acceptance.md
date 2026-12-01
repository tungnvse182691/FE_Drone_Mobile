# 08. Kiểm thử & Nghiệm thu (Testing and Acceptance)

> Cập nhật: `2026-12-01` · FE xuất bản `64e2c92` · BE đối chiếu `57f5e28` · Trạng thái: `SOURCE_VERIFIED`

## 1. Các tầng kiểm thử trong RoadGuard Mobile

| Tầng kiểm thử | Lệnh / Công cụ điển hình | Mục tiêu xác minh | Giới hạn (không thay thế được gì) |
| :--- | :--- | :--- | :--- |
| **1. TypeScript check** | `npm run typecheck` (`tsc --noEmit`, trên Windows có thể cần `$env:NODE_OPTIONS = "--max-old-space-size=4096"`) | Kiểm tra toàn bộ kiểu dữ liệu, contract DTO và import | Không kiểm tra logic runtime hay hành vi native |
| **2. Targeted tests** | `node --test tests/<suite>.test.cjs` | Kiểm nhanh logic theo phạm vi đang sửa (Crew offline, Time Anchor, Native security config, Operator/Reporter workflows) | Không thay thế full regression và không chứng minh HTTP/Android thật |
| **3. Full regression** | Lệnh trong README là `node --test --test-concurrency=1 tests/*.test.cjs`. Checkpoint video-only ghi 2.559/2.559 PASS ngày 30/11/2026 với concurrency `4` | Phát hiện regression chéo giữa các module | Evidence host từ Node/JVM harness. Android có gate riêng |
| **4. Native probe** | Harness tại `tests/native-probe/` chạy trực tiếp trên Android | Xác minh thực tế `AndroidKeyStore`, `KeyInfo`, `BOOT_COUNT`, `SQLCipher`, `LocalMediaVault` trên phần cứng/ROM cụ thể | Chỉ phản ánh đúng thiết bị & API level đã chạy probe |
| **5. Android Smoke & E2E với Docker thật** | Dev Client + Metro (`8081`) + Docker BE (`18181`) + `adb reverse` + `logcat` + screenshot | Xác minh toàn luồng UI → API → BE guard → SQL Server/MinIO → readback → `force-stop`/restart recovery | Cần bảo toàn fixture riêng và không làm bẩn dữ liệu dùng chung |

---

## 2. Nhãn kiểm chứng

Đây là nguyên tắc kỷ luật cốt lõi từ [AGENTS.md](../../AGENTS.md) và [skills/roadguard/SKILL.md](../../skills/roadguard/SKILL.md):
- **`SOURCE_VERIFIED`:** Đã đối chiếu mã nguồn và contract tại SHA được ghi.
- **`HOST_TEST_VERIFIED`:** Đã thực thi trên máy phát triển, ví dụ TypeScript, targeted, full regression hoặc interop JVM/Node/.NET.
- **`NOT_RUN`:** Chưa chạy ca kiểm chứng được nêu.
- **`RUNTIME_VERIFIED`:** Phải có bằng chứng thực thi thật trên Android (emulator hoặc thiết bị thật) nối với Backend thật, kèm:
  1. Commit SHA của FE và BE lúc chạy.
  2. Phản hồi HTTP thật và readback từ BE (`GET` xác nhận trạng thái/version/checksum sau `POST`).
  3. Kiểm tra phục hồi sau `force-stop` / mất mạng / đổi cỡ chữ (tùy kịch bản).
  4. Ảnh chụp màn hình trước/sau và log liên quan lưu đúng quy định.
- **Native acceptance (`NATIVE_ACCEPTANCE_VERIFIED`):** Hiện vẫn là **`false`**. Logic test trên JVM hoặc QA software mode trên emulator **không** được dùng để mở cờ production này khi chưa có đầy đủ bằng chứng tương tác thiết bị thật, interop .NET và custody khóa qua restart.

---

## 3. Quy chuẩn Evidence và Worklog

- **Worklogs chính thức** được lưu tại [docs/worklogs/](../worklogs/) — ví dụ các mốc quan trọng gần nhất:
  - [NORMAL-OFFLINE-TIME-ANCHOR-20261130.md](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md): Bằng chứng `NORMAL_OFFLINE_CLOSEOUT_PASS` và `TIME_ANCHOR_ANDROID_PASS` trên emulator Android API 34 với Docker `develop-57f5e28`.
  - [ANDROID-FONT-SCALE-NAVIGATION-20261130.md](../worklogs/ANDROID-FONT-SCALE-NAVIGATION-20261130.md): Bằng chứng sửa lỗi overlap Expo Router khi đổi `fontScale` 1.0 ↔ 1.15.
  - [OPERATOR-SURVEY-TYPE-20261130.md](../worklogs/OPERATOR-SURVEY-TYPE-20261130.md) & [CREW-FUNCTIONAL-ACCEPTANCE-20261128.md](../worklogs/CREW-FUNCTIONAL-ACCEPTANCE-20261128.md): Bằng chứng chức năng Operator và Crew.
- **Raw evidence tạm (screenshot, logcat, JSON readback):** Đặt trong `.cache/<tên-lượt-chạy>/` (không commit lên Git) để phục vụ đối chiếu và dọn dẹp theo Storage Hygiene.
- **Kiểm tra tối thiểu trước khi kết luận PASS một checkpoint thay đổi runtime:**
  - Không có lỗi `git diff --check`.
  - `tsc --noEmit` exit `0`.
  - Targeted tests liên quan PASS 100%.
  - Mọi thay đổi UI phải có ảnh chụp trước/sau trên Android thật hoặc emulator.
  - Không để lọt token, mật khẩu, presigned URL hay thông tin cá nhân vào screenshot hoặc worklog.

Với checkpoint chỉ sửa Markdown, kiểm cấu trúc, link trên tree xuất bản, SHA, độ chính xác API, Mermaid, dữ liệu nhạy cảm và `git diff --check`. Số test trong worklog chỉ áp dụng cho lượt chạy đã ghi. Lượt Time Anchor đầu tiên đạt 2.550/2.551, sau đó chạy lại suite bị lỗi 3/3 và ba suite liên quan 81/81. Full regression sau cập nhật expectation ghi `NOT_RUN`. [Worklog Time Anchor](../worklogs/NORMAL-OFFLINE-TIME-ANCHOR-20261130.md)
