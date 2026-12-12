# Hiệu năng frontend

Bắt đầu từ dữ liệu Wave 0. Gộp phép tính lặp theo từng hàng, giữ key theo định danh thật, không tạo cache xuyên người dùng hay môi trường. Với tập lớn, cân nhắc virtualization sau khi kiểm scroll restore, phân trang và thứ tự. Ưu tiên mount map/media khi cần, bảo toàn camera/video lifecycle và tín hiệu thu hồi phiên.

Giữ nội dung hợp lệ trong lượt refresh và chặn cập nhật đến từ phiên cũ. Lệnh ghi giữ version, journal, scope và receipt theo quy tắc hiện hành. Đo native cold/warm navigation, render list, map/video và bộ nhớ trên thiết bị thật. Báo cáo riêng kết quả phân tích source, kết quả test và số đo thật.
