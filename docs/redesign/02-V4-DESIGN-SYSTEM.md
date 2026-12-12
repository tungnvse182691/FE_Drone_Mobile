# Khóa thiết kế V4

- Bản chuẩn owner tại `F:\Fake_admin\Downloads\RoadGuard_HoangHai_V4.html`.
- SHA256 đã xác minh `8ef39c33f24a7bd0644531999594dc24f236e8ee95ca7d02d1ed2c076e9ab179`.
- Cascade sử dụng các khai báo dưới phần ghi chú V4, kể cả media query hẹp. Prototype dùng để đối chiếu hình ảnh với dữ liệu mẫu. App native giữ dữ liệu và handler thực.
- App dùng Roboto đã có trong dự án. Tên RoadGuard và Hoàng Hải có phân cấp riêng. Chọn cỡ tiêu đề 22–24sp theo yêu cầu mật độ của owner.

| Token | Sáng | Tối |
| --- | --- | --- |
| Canvas / surface | #EFECE6 / #FFFFFF | #0E0C0D / #1C1819 |
| Chữ / chữ phụ / viền | #171310 / #665D55 / #E6DDD5 | #F5F2EE / #BDB5AE / #393031 |
| Header / cam nhận diện | #181411 / #F97316 | #121011 / #F97316 |
| CTA / màu chữ | #B53808 / #FFFFFF | #FF9447 / #14100D |
| Icon nền cam nhạt | #FFF7ED | #342216 |
| Mint / lavender / sky | #E0F1E9 / #ECE7F8 / #E2EBF8 | #20372A / #352C49 / #24374B |
| Sand / rose | #FBF0D4 / #FAE5E5 | #3E301A / #41252E |
| Bản đồ nền / contour / đường | #E9E4DA / #C7BBA9 / #AD9C88 | #201C1A / #544239 / #706156 |

Header Obsidian khoảng 61dp, logo cam 34dp bán kính 9. Dock dùng surface, icon pill bán kính 10 và chữ 10–11sp. Group radius 14, row tối thiểu khoảng 68dp với icon nền tròn 40dp, khả năng tăng chiều cao theo text scale. Input 16sp, nút và input cao tối thiểu khoảng 49dp, radius 10. Bottom sheet bo trên 20dp, map giữ dữ liệu và quyền hiện có. Dùng màu cam đậm có tương phản cho CTA, màu pastel nhất quán theo ngữ nghĩa.
