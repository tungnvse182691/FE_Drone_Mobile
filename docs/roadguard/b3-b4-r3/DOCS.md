# Nhóm viết báo cáo · B3 và B4 | 14/12/2026

**Phạm vi.** Danh mục sửa để tác giả thực hiện trên Template v2 và guide SEP490. Chưa thay Word, Excel, PDF, Draw.io hay Google Drive. Mốc mục, hình và hàng lấy từ bảng đối chiếu 04-DOCS.md của RC4.1 và tên tệp trong drive-download-20261213T044814Z-1-001. Khi bản thảo đổi trang, tìm theo mã và caption.

## Nội dung thống nhất

- **TARGET_CONFIRMED.** Một Case có một màn hình PM. Nhóm theo báo cáo, mở sẵn nhóm thiếu điểm. PM xem chứng cứ ngay tại thẻ điểm, gắn lỗi đã có hoặc tạo lỗi mới nếu chưa có mã. Dữ liệu thiếu thì yêu cầu xác minh tiếp. Chỉ kết luận dứt điểm một lần khi mọi điểm bắt buộc đã đủ. Một kết luận Case không tự xác nhận đã sửa xong.
- **Ví dụ chạy xuyên tài liệu.** K17 gồm R17 → P1 → D1, R18 → P2 → D2 và R19 → P3 → D1. Khi P2 còn thiếu, PM thấy 2/3 và nhóm R18 mở sẵn. Đủ 3/3 thì PM kết luận Case một lần. Bản đồ chỉ đếm hai lỗi. Sau khi công bố D1 hoàn tất và D2 đang xử lý, R17 và R19 hiển thị 1/1, R18 hiển thị 0/1. Mỗi người chỉ xem báo cáo của mình.
- **B3 đã có mã cục bộ.** Mỗi lỗi khảo sát/đo hoặc điểm xác minh cần 3–5 ảnh khác nhau. Mỗi lần sửa Fast Track hoặc NORMAL có 3–5 trước và 3–5 sau. Dùng lại bộ vừa đo cùng lần đi. Khóa bổ sung khi chốt. Fast Track lấy giờ ảnh cuối từng bộ đã ký, GPS trước sửa. Không dùng giờ đồng bộ làm giờ thi công. Tách quy tắc cho Reporter, Drone và ảnh NORMAL.
- **Thay nội dung cũ.** Nhiệm vụ giữ chính sách tại lúc giao. PM có thể phát hành V2 khi việc cũ giữ V1. Nhận việc online rồi làm offline, bỏ trần 24 giờ. Trễ vẫn tiếp nhận hồ sơ hợp lệ. Không tự mở tuyến khi quá hạn. B5 xử lý NORMAL đến khi Sup xác nhận. B6 cung cấp bằng chứng phủ điểm Drone. Không ghi hai luồng này đã nghiệm thu.

## Vị trí và cách sửa

| Bản nguồn | Vị trí cần tìm | Thay đổi cụ thể |
|---|---|---|
| RP1 v1.3 | Mục 3 Figure 1, mục 4 Table 5, 5.1 Table 6 WF-02/03/04, mục 6 Table 7 | Thêm yêu cầu bổ sung của Sup, phản hồi và tiến độ của Reporter. Phân biệt khung AI chờ PM với lỗi thật. Bổ sung kết quả theo điểm, người duyệt và tiêu chí kiểm đếm duy nhất. Giữ một hệ thống trên Context Diagram. |
| RP2 v1.2 | Mục 1–3 Tables 2–4, mục 4–5 Tables 5–6, mục 6 Table 7 | Bổ sung việc đối chiếu khóa nguồn, quyền ảnh, tranh chấp khi tách và việc đã đồng bộ nhưng Case chưa nhận. Giao QA hai tài khoản Reporter, hai phiên PM, nguồn gửi lặp và sai tuyến. Không tự điền ngày Git hay số giờ. |
| RP3 v1.13 | Mục 2 Table 3, 3 Table 4 BR-08–15/20/22, 4.1 Table 5, 4.2–4.3 Tables 6–26, mục 5–9 | Sup điều phối với accuracy 0–60 m, cách tim ≤60 m và trong hai đầu. Sai phạm vi chọn lại hoặc yêu cầu bổ sung cùng reportId. BR-09 gợi ý lân cận không có quyền gộp hay điều phối. PM quyết định liên hệ từng nguồn, xác nhận severity, không suy từ AI. Thêm quy tắc ảnh Crew và giờ ký vào FR-18–21 và 29–31. |
| RP3 · Hình | Figure 4a/4b/4b2, 5b, 6a/6b, 9 + Table 27, 11–12 và UI-09 | 4a vòng bổ sung quay về đánh giá mới. 4b FIELD/DRONE về đúng điểm. 4b2 gắn, tạo và tách nguồn. 5b AI chờ duyệt. 6a/6b đếm bộ ảnh. Figure 9 tách trạng thái Case và tiến độ sửa. UI-09 thêm màn PM nhóm theo báo cáo, nút chốt chung, số điểm còn thiếu và lý do. |
| RP4 v1.1 | Mục 3.1 Tables 11A–K, 3.2 SD07–09/10/11/24, 3.4 | Tách Report, Case, điểm, lần giao, kết quả, nguồn, bằng chứng và lỗi. Thêm quan hệ nhiều nguồn về cùng lỗi, mỗi Report mới có một điểm và một lỗi phản ánh. Sequence ghi W36 → W07/W41 → W08 hoặc W09 → M14 → W07 mới. W37 → W19 → M07 → W23 → W10 → quyết định nguồn → W11. SD24 công bố riêng mỗi báo cáo và chống gửi trùng. Không ghi tên bảng đề xuất như bảng production. |
| RP5 v1.6 | Word phạm vi, môi trường, kết quả. Test Cases.xlsx sheet Commitment 17–37, Test Cases 41–83, 84–118, 119–181, 182–224, 235. Unit Test.xlsx sheet Functions 15–34 | Chèn ca dưới đây theo mã, rà liên kết và công thức tổng Statistics. Giữ kết quả cũ cùng mốc chạy. B4 ghi Designed hoặc Not Run. Không đổi thành Pass từ ảnh mock, kiểm tài liệu hay kết quả unit B3. |
| RP6 v1.9 | 3.2 trang 12–13, 3.4 trang 17–18, mục 5 Table 11 | Tách hướng dẫn Sup chọn đúng tuyến, Reporter nhận lý do rồi bổ sung cùng mã, PM xử lý một Case nhiều nguồn. Thêm ảnh màn hình bộ đếm 3/5, khóa 5/5, thao tác thay trước khi chốt và cảnh báo khi trễ. Ghi chờ minh chứng khi chưa có bản app. |
| RP7 v1.1 | Baseline, I–III, IV nghiên cứu, V thiết kế, VI kiểm thử, phần hướng dẫn | Chỉ ghép phần RP1–6 đã duyệt, cập nhật mục lục, tham chiếu và lịch sử. Giữ số benchmark AI theo lần chạy, tách số khung, số nguồn, số lỗi thực và số báo cáo hoàn tất. |

## Ca kiểm để đưa vào RP5

| Ca | Tác động và kỳ vọng |
|---|---|
| A43, A11 | 60 m đúng hai đầu đủ điều kiện không gian. 60,01 m hoặc vượt đầu tuyến thì chặn. W09 → M14 giữ R17. Gửi W08 với đánh giá cũ bị từ chối. |
| A08 | Gửi đúng điểm, gửi sai phân công, thiếu tệp, báo không thấy lỗi có bằng chứng, SURVEY trống. Chỉ điểm hợp lệ làm thay đổi nhóm tương ứng. |
| B4-UX | K17 còn 1/3 điểm thiếu. Mở đúng nhóm, xem ảnh, gắn D1 hoặc tạo D2. Thử hai PM thao tác đồng thời. Chốt chung khi đủ, không sinh thêm mã vì gửi lại. |
| A44, A16 | CONFIRM/LINK/DISMISS trên ba khung. Tách đúng nguồn có ảnh rõ. Bản đồ đếm D1 một lần trước tách, hai lỗi sau tách. |
| A33 | R17 và R19 về D1 đạt 1/1. R18 về D2 có 0/1. D2 hoàn tất thì R18 nhận đúng một lần. Kiểm quyền bằng hai tài khoản. |
| B3 ảnh và giờ | Thử 2, 3, 5, 6 ảnh ở mỗi bộ. 5 trước + 3 sau hợp lệ về số lượng, 5 + 2 không đạt. 10:58 bắt đầu, 11:00 hết hạn, 11:05 hoàn thành, 11:20 đồng bộ vẫn vào hậu kiểm nếu các điều kiện khác đạt. |

**Quy ước hình áp dụng toàn bộ RP.** Dùng nguồn Draw.io, đen trắng, không chồng chữ, dây và box. Activity có một điểm bắt đầu và một điểm kết thúc theo quy ước dự án. Tách điều kiện thành nhánh hoặc hình con rõ nghĩa, không thêm nút merge rỗng hay nối hai luồng thay thế trực tiếp vào cùng Action. Ghi đúng loại hình, giữ caption theo template, kiểm Word và PDF ở mức hiển thị thực. Chỉ giữ bản liền trước làm backup khi thực sự sửa hình.

## Quy tắc Report một lỗi một điểm · TARGET_CONFIRMED

Một Report mới phản ánh một lỗi nghi ngờ. M11 tạo Report riêng, chưa xác nhận một Defect thực tế. R17 có thể gồm nhiều ảnh của cùng lỗi. **Thêm ảnh** giữ nguyên nháp. **Thêm lỗi phản ánh** tạo nháp độc lập, bộ ảnh và khóa gửi mới. Sau khi gửi thành công, BE trả mã R18 riêng. Không tự gộp theo GPS.

- Ảnh đầu là evidence[0] trong yêu cầu, bất kể giờ chụp hay thứ tự upload hoàn tất. Phải có CAPTURE, latitude, longitude và accuracyMeters từ 0 đến 60 m. Ảnh sau không cứu được ảnh đầu thiếu GPS. BE giữ ảnh phụ và giờ chụp nếu có, không lưu thêm vị trí của ảnh phụ. Chỉ gửi UNKNOWN và bỏ location cho ảnh phụ nếu không cần gửi GPS.
- W09 yêu cầu chụp lại trước điều phối. M14 giữ reportId, dùng ảnh mới, kiểm GPS ảnh đầu bộ phản hồi và ETag hiện tại. Giữ ảnh cũ để đối chiếu. W07 đánh giá lại bằng vị trí mới. Bổ sung thông thường không di chuyển điểm. Khi W08 đã giao điểm, M14 trả 409.
- Báo cáo cũ thiếu GPS hoặc có nhiều vị trí chụp không thể xác định vẫn xem được. Supervisor yêu cầu bổ sung trước điều phối. Dữ liệu cũ không tự tách, không tự ghi đè và không suy ra lỗi từ số ảnh.

### Sửa cụ thể luồng Reporter

| Vị trí | Thay đổi cần ghi |
|---|---|
| RP3 · Use Case gửi phản ánh, BR và UI | Tách “Thêm ảnh” và “Thêm lỗi phản ánh”. Mô tả điều kiện GPS ảnh đầu, giữ nháp khi 400, giữ khóa khi thử lại và mã mới khi thêm lỗi. Ghi ngoại lệ bổ sung khi Sup yêu cầu. |
| RP3 · Figure 4a và UI-09 | Vẽ vòng W09 → M14 → W07 trên cùng R17. Tạo R18 bắt đầu lần gửi mới. Không nối hai lỗi vào một Report. PM xử lý từng thẻ trong một Case. |
| RP4 · mô hình và sequence | Report có 1..* ảnh gốc, một vị trí hiệu lực, 0..* lần bổ sung. Một Case tập hợp nhiều Report. Chỉ sau điều phối mới có điểm xác minh. Nhiều Report có thể trỏ cùng Defect sau xác minh. |
| RP5 · ca M11, M14, W08, W10, M13 | Thử đảo thứ tự upload, khóa gửi trùng, GPS thiếu, 60 và 60,0001 m, ảnh phụ có vị trí khác, bổ sung muộn, báo cáo mới và công bố độc lập. Không ghi PASS cho ứng dụng khi chỉ có kết quả BE. |
| RP6 · hướng dẫn Reporter | Đặt hai nút cạnh bộ ảnh. Chụp lại vị trí khi được yêu cầu qua thông báo. Minh họa lịch sử R17 và R18 thành hai dòng. |
