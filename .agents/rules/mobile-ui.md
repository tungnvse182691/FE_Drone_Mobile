# Quy tắc kiểm tra giao diện Mobile

Áp dụng cho thiết kế mới và khi chỉnh màn hiện có của mọi vai trò. Đọc [skill dự án](../skills/roadguard-mobile-ui/SKILL.md) và [DESIGN](../../skills/DESIGN.md). Quyền, dữ liệu và bước duyệt theo từng vai trò.

- [ ] Người dùng biết đang thao tác trên đối tượng nào, hạn nào cần ưu tiên và bước kế tiếp. Mã dễ nhận ra, thời gian giao khác hạn hoàn thành. Không dựa riêng vào màu.
- [ ] Đọc được tiếng Việt dài ở 100% và 150%, nút tối thiểu 48 × 48, icon có nhãn, không cắt lý do khóa. Một vùng cuộn chính, không tràn ngang hoặc bị thanh dưới che.
- [ ] Kiểm tra computed style khi chuyển màn, mở sheet và xem bản đồ. Tất cả tiêu đề cùng cấp phải khớp họ chữ, cỡ, độ đậm và chiều cao dòng trong DESIGN. Kiểm tra cả chữ có dấu, placeholder, nhãn nút và số. Chỉ mã nhiệm vụ có ngoại lệ monospace.
- [ ] Thẻ và sheet mở đúng bản ghi theo mã ổn định, kể cả hai dòng trùng tên. Back bảo toàn lựa chọn, bản nháp và vị trí cuộn khi quay lại danh sách. Nêu rõ nếu dữ liệu mẫu mất sau tải lại.
- [ ] Bản đồ có chú giải, vị trí đích, trạng thái khi chưa định vị và cách quay lại. Hướng thẳng và lộ trình đi đường phải được phân biệt. Kiểm tra mất WebGL và GPS riêng.
- [ ] Kiểm tra rỗng, đang tải, lỗi, mất mạng, quyền bị từ chối, thao tác lặp và thử lại khi có liên quan. Không báo thành công khi chỉ mới lưu máy.
- [ ] Playwright thao tác qua giao diện, thử luồng chính và ngoại lệ. Chrome DevTools đối chiếu 390 px sáng/tối, vùng bấm, console, mạng và lỗi hiển thị. Ghi những ca chưa thử. Không dùng dữ liệu thật cho mẫu.
- [ ] Chỉ tích hợp sau khi mẫu được duyệt. Giữ kiểm thử native và API riêng theo scope ứng dụng. Không thêm dependency, API hay quyền ngầm từ mẫu.
- [ ] Nếu bàn giao HTML độc lập, mở chính file ở chế độ mất mạng. Kiểm tra ảnh, bản đồ MapLibre, camera mẫu, Back và yêu cầu mạng ngoài. Không dựa riêng vào bản chạy qua localhost.
