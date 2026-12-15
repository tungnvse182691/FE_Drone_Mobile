# Reporter · Duyệt giao diện ở 390 px

Bản mẫu tương tác độc lập cho vai trò **REPORTER**, dựng trực tiếp từ bộ dùng chung [shared-390](../shared-390/LAYOUT-GUIDE.md) (`roadguard-390.css` + `roadguard-shell.js` `RG.*`) và bám sát hợp đồng [RoadGuard B3/B4 R3](../../roadguard/b3-b4-r3/MOBILE/MOBILE.md).

Không gọi API thật, không sửa `app/` hay `src/`, không áp ngưỡng 3–5 ảnh của Crew hay luồng clip Drone. Xem đối chiếu API tại [REPORTER-API.md](REPORTER-API.md).

## Mở và đóng gói

```powershell
node docs/design/reporter-390/pack.cjs "$env:TEMP/RoadGuard-Reporter-Preview-390.html"
python docs/design/reporter-390/serve.py --port 4393
```

Mở [http://127.0.0.1:4393/docs/design/reporter-390/](http://127.0.0.1:4393/docs/design/reporter-390/) ở kích thước **390 × 844** (Sáng/Tối × chữ 100%/150%).

## Kịch bản kiểm tra bắt buộc (B3/B4 R3)

1. **1 Report = 1 lỗi = 1 điểm GPS (`M11`):** Vào **Gửi phản ánh** → thử chọn `GPS yếu (75 m)` hoặc `Mất GPS` và chụp ảnh đầu → xác nhận nút gửi khóa và nêu rõ *ảnh phụ không thay thế được GPS ảnh đầu*. Đổi về `GPS đạt (18 m)` → chụp lại ảnh đầu → bấm **Thêm ảnh phụ** (giữ nguyên nháp) → nhập mô tả → bấm **Gửi phản ánh (M11)**. Thử **Thêm lỗi phản ánh** để xác nhận tạo nháp độc lập và khóa gửi mới.
2. **Tiến độ công bố (`M12` + `M13`):** Mở **Phản ánh** → mở hai phản ánh trùng tiêu đề (`RPT-019` và `RPT-022`) để kiểm mở đúng theo `reportId`. Kiểm `RPT-019` hiện `1/2 hoàn tất` (không báo hoàn tất cả báo cáo khi `complete = false`); kiểm `RPT-022` (`0/0`) không suy ra hoàn tất.
3. **Bổ sung vào cùng báo cáo (`M14`):** Mở `RPT-017` → bấm **Bổ sung vào báo cáo RPT-017 (M14)** → kiểm hiển thị lý do, ảnh gốc, chụp ảnh bổ sung (GPS 16 m) → gửi `M14` → kiểm cả ảnh gốc lẫn ảnh mới đều được giữ lại. Thử nút `Thử lỗi 412` (giữ nháp, nạp lại ETag) và `Thử 409 (W08)` (dừng gửi khi đã điều phối).
4. **Đánh giá & Tài khoản:** Mở `RPT-015` (đã hoàn tất) để thử đánh giá 1–5 sao. Mở **Tài khoản** (khớp `Ho-so.png`) và **Hàng đợi ảnh** (khớp `Dong-bo.png`), đổi Sáng/Tối và cỡ chữ 150%.
