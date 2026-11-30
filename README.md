
# RoadGuard Mobile

Ứng dụng Expo Router và TypeScript của Bê tông Hoàng Hải dành cho Crew, Drone Operator và Reporter. Zustand quản lý trạng thái phiên và thao tác cục bộ. TanStack Query quản lý dữ liệu đọc từ Backend. SQLite lưu nháp và hàng đợi ngoại tuyến.

## Cấu trúc

- `app/` chứa route Expo Router, bố cục và màn hình theo vai trò.
- `src/` chứa API adapters, state, dữ liệu ngoại tuyến và các component dùng chung.
- `modules/` chứa module Expo native, gồm mã bảo mật ngoại tuyến và Media Vault.
- `tests/` chứa regression, fixture và công cụ kiểm chứng. `docs/` lưu đặc tả và worklog.

## Chạy ứng dụng

Tại thư mục gốc, dùng Node.js 22 có `node:sqlite` (đã kiểm với 22.15.1) và npm. Cài dependency từ lockfile khi thiết lập workspace. Mở RoadGuard Dev Client đã cài trên thiết bị sau khi khởi động Metro.

```powershell
npm ci
npm start -- --dev-client
```

- **Dev Client `x86_64`** dùng cho Android emulator `x86_64` và kết nối Metro trong phiên phát triển.
- **APK `arm64-v8a`** dùng cho thiết bị ARM64 thật, như OPPO nghiệm thu. Kiểm đúng ABI của APK và thiết bị trước khi cài. Kết quả trên emulator và nghiệm thu trên thiết bị thật được ghi riêng. Xem [worklog Android](docs/worklogs/ANDROID-FONT-SCALE-NAVIGATION-20261130.md) để truy vết Dev Client hiện có.

## Kết nối Backend

Android emulator mặc định gọi `http://10.0.2.2:18081/api/v1` trên máy host. Với thiết bị thật, đặt `EXPO_PUBLIC_API_HOST` thành IP LAN của máy chạy Docker trong `.env.local`. Đặt `EXPO_PUBLIC_API_PORT` nếu sandbox công bố cổng khác, rồi khởi động lại Metro. Các biến `EXPO_PUBLIC_*` xuất hiện trong bundle, vì vậy chỉ dùng chúng cho cấu hình công khai. Xem [cấu hình API client](src/api/client.ts).

## Kiểm chứng và artifact

```powershell
npm run typecheck
node --test --test-concurrency=1 tests/fix01-sqlite.test.cjs
node --test --test-concurrency=1 tests/*.test.cjs
```

Lệnh cuối chạy full regression. Chỉ chạy khi checkpoint yêu cầu và môi trường đáp ứng các điều kiện trong [hướng dẫn review](skills/code-review/SKILL.md). Kiểm dung lượng C/D và RAM trước khi chạy.

Test harness lưu fixture mới trong `.cache/test-runs/` theo mã lượt chạy và dọn sau khi đóng các tài nguyên. Nếu worker bị buộc dừng, dùng mã lượt chạy và `.roadguard-test-run.json` để kiểm tra ownership, tiến trình và file handle trước khi dọn. Giữ evidence cần cho nghiệm thu và APK cần sử dụng ngoài Git. Xem [AGENTS.md](AGENTS.md) mục 4.1 trước khi tạo hoặc dọn artifact.
