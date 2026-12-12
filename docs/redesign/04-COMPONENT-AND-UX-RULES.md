# Component, điều hướng và bố cục

- `src/design-tokens.ts` sở hữu token. Dùng theme hook trong màn hình và component có màu động. Header, dock, nút, field, surface và hàng nhóm dùng component chung.
- Mỗi màn sở hữu một tiêu đề. Bỏ lời chào, nhãn vai trò trang trí và giải thích lặp. Giữ hướng dẫn nghiệp vụ, lỗi, nhãn trường, đơn vị và trạng thái thực.
- Hàng đối tượng ưu tiên nhãn, tối đa vài metadata cần thiết, giá trị/trạng thái và chevron nếu mở chi tiết. Danh sách có tập dữ liệu lớn cần phân trang thực. Giữ thứ tự từ contract và ưu tiên trạng thái ở các nhóm có nguồn hợp lệ.
- Root Stack luôn mount. Giữ nhóm role, phiên, must-change-password, các route chi tiết và fallback Back. Khi quay lại giữ draft, bộ lọc và vị trí trong danh sách khi có thể.
- Input có nhãn hiện diện, lỗi có feedback và kích thước chạm mục tiêu 48dp. Tôn trọng font scale, safe area, IME, reduced motion. Nút có disabled/loading thực và semantics phù hợp.
