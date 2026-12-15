# Quy tắc chung cho Web và Mobile

## 1. Chính sách và Fast Track

- PM lập và ban hành một chính sách cho toàn dự án. Bắt buộc cấu hình đủ sáu mã `ALLIGATOR_CRACK`, `LONGITUDINAL_CRACK`, `OBLIQUE_CRACK`, `POTHOLE`, `REPAIR_PATCH`, `TRANSVERSE_CRACK` trước khi giao Crew khảo sát, đo hoặc sửa. Hiển thị từng mã có được Fast Track hay chỉ NORMAL theo chính sách. Supervisor xem danh mục, quyền chỉnh danh mục bị chặn.
- Ghim bản chính sách khi giao. Việc giao lúc 07:00 theo V1 tiếp tục dùng V1 kể cả nhận sau khi V2 phát hành lúc 09:00. Chỉ việc giao theo V2 dùng V2. Web dùng các quyền hành động trong W02 và phản hồi BE để quyết định khả năng chỉnh. Khi thiếu chính sách, đưa PM tới màn tạo và giữ dữ liệu đã nhập.
- Crew đo từng lỗi. Fast Track đủ điều kiện thì sửa tại chỗ, kể cả lỗi mới trong phạm vi tuyến được giao. Kiểm phạm vi bảo hành, thời hạn nhiệm vụ và điều kiện bản đã ghim. Bỏ trần 24 giờ. Sau đồng bộ, PM hậu kiểm từng kết quả. Supervisor xem bản tổng hợp. PM yêu cầu làm lại thì chuyển lỗi vào kho NORMAL.
- Ổ gà nhỏ phải đạt đồng thời giới hạn dài, rộng, sâu, thể tích và checklist. Với cả ba kích thước nhập bằng mm, `volumeM3 = lengthMm × widthMm × depthMm / 1_000_000_000`. Mobile tính và gửi chuỗi m³ đủ chín chữ số thập phân. Dùng số nguyên chính xác cho tích, định dạng ở bước cuối. Ví dụ 300 × 200 × 30 mm → `0.001800000` m³. Màn hình chỉ hiển thị thể tích đã tính.
- Chụp ảnh trước khi sửa. Mốc bắt đầu dùng thời gian đã ký của ảnh cuối bộ trước. Mốc hoàn thành dùng thời gian đã ký của ảnh cuối bộ sau. Fast Track lấy GPS ở bộ trước, bộ sau giữ giờ chụp và nguồn ký. PM giám sát tổng khối lượng sau đồng bộ, từng lỗi xét độc lập.

## 2. Định vị, ảnh và nhận diện lỗi

| Tình huống | Quy tắc |
| --- | --- |
| GPS điện thoại cần dùng | `accuracyMeters` từ 0 đến 60. Lưu giá trị và thời điểm lấy. |
| Reporter và lỗi mới Crew | Điểm nằm trong hai đầu tuyến và cách tim tuyến tối đa 60 m. Supervisor không thể điều phối Case thiếu GPS hoặc ngoài vùng. Có thể chọn lại dự án hoặc yêu cầu Reporter bổ sung và kèm lý do. |
| Một Report | Một lỗi, một điểm lấy từ ảnh đầu tiên. Ảnh sau bổ sung cùng lỗi. “Thêm lỗi phản ánh” tạo báo cáo riêng. |
| Crew khảo sát, đo, xác minh lại | Tối thiểu 3, tối đa 5 ảnh hiện trạng cho mỗi lỗi hoặc điểm xác minh trong từng vòng. Giữ thứ tự và nguồn ảnh. |
| Crew sửa | 3–5 ảnh trước và 3–5 ảnh sau, tính riêng mỗi bộ. Có thể dùng lại bộ trước đã chụp trong cùng lần đi nếu còn đúng nguồn và điểm. Đủ 5 ảnh hợp lệ thì dừng thêm ảnh. Crew có thể thay ảnh mờ trước khi nộp. Bằng chứng của vòng đã nộp chỉ đọc. |
| Ảnh sau NORMAL | Giữ `defectId` gốc. Đến 60 m nhận, trên 60 đến 120 m nhận kèm cảnh báo, trên 120 m cho chụp và giữ nháp, chặn nộp. Hiện vòng 60 m và ảnh gốc để Crew đối chiếu. |
| Hư hỏng khác | Tạo hồ sơ mới khi thực địa xác nhận là lỗi khác. GPS dùng sàng lọc vị trí. Ảnh, mã nguồn và quyết định PM xác định quan hệ. |
| AI và bản đồ | Khung hình AI là ứng viên đến khi PM xác nhận. Giữ từng nguồn Reporter, AI và Crew. Heatmap đếm lỗi thực tế. |

## 3. Nhiệm vụ Crew và gói NORMAL

1. Mỗi thời điểm một công việc Crew giữ khóa trên tuyến. Xếp khảo sát hoặc đo trước, sửa sau. Chuyến khảo sát độc lập có thể hoàn thành với 0 hoặc nhiều lỗi. Chỉ một Crew nhận toàn gói sửa của tuyến.
2. Tất cả nhiệm vụ nhận online. Sau M03 và tải đủ M05 mới làm offline. PM đổi người tối đa một lần trước khi Crew nhận, kể cả khi A từ chối. Popup duy nhất xác nhận PM đã liên hệ, B chỉ thấy nút Nhận. Sau thu hồi, dữ liệu từ phân công cũ bị từ chối.
3. PM gom lỗi trong kho theo tuyến, giao đo từng lỗi. Xử lý Fast Track đã làm tại chỗ riêng. Với NORMAL, PM trình phương án khả thi và checklist từng lỗi. Supervisor xem từng lỗi. Một dòng bị trả sẽ trả cả bản kế hoạch. PM chỉnh theo góp ý và trình lại toàn bộ với phiên bản mới.
4. Sau khi giao, Mobile ghi biên nhận từng dòng qua M07. PM chỉ duyệt NORMAL sau M10 của vòng. `REWORK` yêu cầu 3–5 ảnh trước và 3–5 ảnh sau mới. `VERIFY_AGAIN` yêu cầu 3–5 ảnh hiện trạng mới. Dòng đã đạt được kế thừa. Giữ lịch sử vòng cũ.
5. Trễ vẫn tiếp nhận. PM và Supervisor thấy giờ, cờ trễ và lý do nếu có. Giữ khóa tới thời điểm gói đủ điều kiện và Supervisor xác nhận hoàn tất qua W31, kể cả khi bảo hành hết sau lúc giao.
6. PM được rút toàn kế hoạch trước giao trong các trạng thái cho phép. Lỗi tái phát thành hồ sơ mới, PM xác nhận liên kết về lỗi và gói nghiệm thu cũ. Hồ sơ cũ còn trong lịch sử và bị chặn gắn nguồn mới.

## 4. Ca xuyên hai team

| Ca | Dữ liệu và điều kiện đạt |
| --- | --- |
| Chính sách V1 → V2, đổi A → B | Web giao V1, phát hành V2, đổi A trước nhận. Mobile B chỉ nhận online và tải V1. A gửi từ phân công cũ bị từ chối. Web không mở lượt đổi thứ hai. |
| R17 và R18 cùng Case | Tạo hai Report riêng. Web hiển thị một màn Case nhóm theo Report, tự mở nhóm thiếu. Kết quả Crew về đúng Case/Report/Point do BE gắn. PM chọn gắn lỗi hoặc tạo lỗi trên thẻ, rồi chốt Case một lần. |
| D1 đạt, D2 làm lại, D3 xác minh, D4 Fast Track | Vòng sau chỉ M10 biên nhận của D2/D3 trong `requiredResultIds`. Web hiện D1 kế thừa và D4 ở ngăn Fast Track. Sup xác nhận sau khi cả gói đạt. |
| NORMAL trễ và hết bảo hành sau giao | Mobile gửi đủ và vẫn được nhận. Web có cảnh báo trễ, vẫn duyệt và nghiệm thu. Khóa tuyến chỉ mở sau W31. |
| Tiến độ Reporter | PM đọc Case/ETag bằng W46, công bố đúng Report bằng W45. Mobile đọc M13. Report khác giữ dữ liệu công bố riêng. |
| Drone mock | Tuyến 9 km, ba đoạn rộng 3/4/5 m, một nhiệm vụ và ba chặng cho một dải chạy suốt. Thêm chặng theo cấu hình dải bổ sung. Clip thiếu GPS hoặc khoảng phủ thiếu chỉ yêu cầu bù phần liên quan. |

## 5. B6 · Giao bay tuyến dài và hiển thị hai mép đường

### Ca chung 9 km

| Đoạn trên tuyến | Bề rộng toàn phần | Mỗi mép cách tim |
| --- | ---: | ---: |
| 0–2.600 m | 3 m | 1,5 m |
| 2.600–3.400 m | 4 m | 2 m |
| 3.400–9.000 m | 5 m | 2,5 m |

Một dải chạy liên tục theo `requiredStrips[]` có ba chặng 0–3.000, 3.000–6.000 và 6.000–9.000 m trong một mission của một Operator. Chặng 1 đi qua mốc 2.600 m, chặng 2 đi qua mốc 3.400 m. Một clip hiện hành mỗi chặng. Nếu có dải bổ sung, Web chia thành chặng trong đúng khoảng được cấu hình của dải đó. Số dải do BE cung cấp theo tuyến và phiên bản hình học. Cùng quy tắc đó, tuyến 10.000 m với một dải liên tục có bốn chặng 0–3.000, 3.000–6.000, 6.000–9.000 và 9.000–10.000 m, tương ứng bốn clip hiện hành trong cùng nhiệm vụ.

### Hai mép trên Web và Mobile

1. Đọc tọa độ đầu vào `[kinh độ, vĩ độ]`. Chuyển tim tuyến sang mặt phẳng tính theo mét. Dựng pháp tuyến từ hướng tim tại mẫu, dịch trái và phải mỗi bên `widthM / 2`, rồi chuyển tọa độ từng mép về `[kinh độ, vĩ độ]`.
2. Tạo đúng hai `LineString` hoặc `Polyline` mở. Giữ hai đầu rời, không fill và không đóng vòng. Khi làm nổi chặng, đổi kiểu nét của hai mép trong phần giao với khoảng chặng.
3. FE nội suy bề rộng chuyển tiếp quanh 2.600 và 3.400 m để hai nét liền và đổi rộng mượt. Có thể chèn mẫu dọc tim để render. Nếu payload chỉ có tọa độ tim và lý trình đoạn/chặng, dùng chiều dài cộng dồn dọc tim để đặt vị trí hiển thị theo lý trình. Vị trí tính từ đó dùng cho bản đồ và điều hướng. Giữ nguyên `fromM`, `toM`, `stripId` và `geometryVersion` do API cung cấp hoặc được chốt trong kế hoạch gửi BE.
4. Nghiệm thu trên mỗi client bằng mắt và bằng số. Toàn tuyến thấy hai nét mở xuyên suốt. Ở các phần ổn định, mỗi mép cách tim tương ứng 1,5 m, 2 m, 2,5 m. Mobile chọn chặng 2 chỉ làm nổi 3.000–6.000 m. W32 và M18 giữ ID và phạm vi đúng hợp đồng.

Trạng thái `MOCK_ONLY_B6`. Xem các ca `H-W07`–`H-W09` và `H-M05`. Kiểm ở môi trường FE và BE ghép nối trước khi bật trên server.
