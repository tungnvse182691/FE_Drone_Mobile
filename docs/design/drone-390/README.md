# Drone Operator · Duyệt giao diện ở 390 px

Bản mẫu tương tác độc lập dành riêng cho vai trò **DRONE_OPERATOR**, kế thừa chuẩn thị giác đã duyệt từ [Crew `1b35a5a`](../crew-390/reference/README.md) và bám sát hợp đồng [RoadGuard B3/B4 Mobile](../../roadguard/b3-b4/MOBILE/MOBILE.md).

Không gọi API thật, không sửa mã nguồn `app/` hay `src/`, không dùng chính sách Crew hay điểm tiếp cận Drone. Dữ liệu tuyến và độ phủ là mô phỏng cục bộ bằng MapLibre GL JS.

Xem đối chiếu chi tiết tại [DRONE-API.md](DRONE-API.md).

## Mở và đóng gói

Chạy trong thư mục `docs/design/drone-390/`, dùng `node_modules` sẵn có của repo Web:

```powershell
$modules = 'D:/Project FE/FE_Drone_Web/node_modules'
node pack.cjs $modules "$env:TEMP/RoadGuard-Drone-Preview-390.html"
python serve.py "$modules/maplibre-gl/dist"
```

Mở [http://127.0.0.1:4391/docs/design/drone-390/](http://127.0.0.1:4391/docs/design/drone-390/) hoặc file HTML độc lập trên Chrome ở kích thước **390 × 844**.

## Kịch bản kiểm tra bắt buộc

1. **Trang chủ & Khảo sát (M15):** Kiểm tra thẻ tiến độ có mẫu số, lịch tuần, 2 lối tắt (`Nhận chuyến`, `Nộp clip bù`). Trong **Khảo sát**, mở hai chuyến trùng tên `Khảo sát tuyến ĐH.05 · Vĩnh Lộc B` (`DRN-021` và `DRN-025`) để xác nhận mở đúng bản ghi theo `missionId`. Kiểm tra chuyến chữ dài `DRN-028` ở 100% và 150%.
2. **Nhận / Từ chối chuyến (M32 → M17):** Mở `DRN-025`, chọn Drone hợp lệ từ `M32`, bấm `Nhận chuyến` hoặc thử `Từ chối` (bắt buộc nhập lý do). Mở `DRN-028` (chuyển giao lại) để xác nhận chỉ có nút `Nhận chuyến`, không có `Từ chối`. Bật `Mất mạng` để xác nhận khóa cả hai nút kèm lý do.
3. **Thay đúng 1 chặng thiếu độ phủ (M16 → M25–M29 → M18 → M19):** Mở `DRN-021` → **Chặng 3** (`Km5 → Km7+500`, thiếu `Km6+200 – Km6+450`). Bấm `Chọn clip thay thế` → đối chiếu `legId`, `replacesClipId`, `geometryVersion` → `Xác nhận tải và nộp clip`. Kiểm tra 3 bước tách biệt: tải tệp → `202` xác minh tệp → `M18` trả `202` chỉ hiện **"Đang kiểm tra clip"** (không báo hoàn tất). Bấm `Kiểm tra kết quả độ phủ (M19)` → chọn `Đạt độ phủ` để xác nhận Chặng 3 đạt, khóa nút thay, và Chặng 1, 2, 4 giữ nguyên.
4. **Ngoại lệ & phục hồi:** Thử `Mất mạng` (lưu nháp theo đúng `legId`), `stale_clip` (nạp lại mã clip mới trước khi thay), `UNKNOWN_OUTCOME` (đối chiếu M19 không tạo yêu cầu trùng), `Lỗi WebGL` (dự phòng dạng chữ), `Đang tải / Rỗng / Lỗi mạng / 403` qua menu ô vuông ở góc phải.
5. **Hiển thị:** Kiểm tra đủ 4 tổ hợp **Sáng/Tối × Cỡ chữ 100%/150%** (đổi trong Hồ sơ hoặc menu mẫu), đối chiếu vùng chạm ≥ 48 px, không tràn ngang, Back bảo toàn bộ lọc và vị trí cuộn.
