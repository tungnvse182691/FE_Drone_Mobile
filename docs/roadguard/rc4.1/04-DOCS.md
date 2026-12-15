> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# RoadGuard · Đối chiếu nghiệp vụ và hướng dẫn cập nhật RP1–RP7, BE, Web và Mobile

## RC4 · Điều kiện cần giữ xuyên suốt

**NORMAL đã giao trong hạn bảo hành phải hoàn tất.** Lúc giao lần đầu, W28 kiểm từng đoạn và lưu căn cứ. Chỉ phê duyệt phương án chưa phải giao việc. Nếu đã hết bảo hành trước lần giao đầu thì không tạo việc, không chiếm tuyến. Với gói hợp lệ, không kiểm lại điều kiện cấp mới khi Crew nhận, tải gói, tiếp tục, nộp muộn, xác minh, làm lại hoặc khi hai cấp duyệt. Giữ nguyên phiên bản chính sách. Không tự gia hạn quyền sửa nhanh mới trên đoạn hết bảo hành.

| Mốc | Điều kiện và kết quả quan sát được |
|---|---|
| Giao | Một Crew, một gói, một khóa tuyến. Chỉ chuyển một lần khi chưa nhận, kể cả A đã từ chối. PM xác nhận liên hệ một lần. B chỉ có nút nhận. |
| Thực hiện | Nhận online, sau đó có thể offline. Thu nhận từng dòng dù trễ. M07 trả biên nhận riêng. M08 khôi phục bằng assignmentId, round, batchId, clientResultId và resultId. Giữ khóa sau khi nhận đủ các dòng riêng lẻ. |
| Nộp đủ | M09 đóng chuyến khảo sát, đo hoặc FIELD đủ điều kiện. M10 nộp NORMAL, chỉ mở quyền chấm cho PM. M10 không mở tuyến. |
| Trả D2 | W30 ghi lý do. Nếu cần, đặt hạn vòng mới một lần. Giữ D1 đã đạt. M08 → M05 → M07 → M10 dùng cùng phân công và vòng mới. Không sửa ảnh đã chốt, không tạo chuyến cạnh tranh. |
| Hoàn tất | W29 đọc lại. PM chấm đủ, Supervisor xác nhận W31 một lần. Lặp lại cùng lệnh không được nhả khóa của nhiệm vụ sau. Kiểm A18, A29, A34 và A41. |

**Hai tình huống dễ nhầm.** Trước thi công, Supervisor trả một dòng thì trả toàn bộ phiên bản phương án. Sau khi Crew nộp đủ, PM trả riêng dòng thi công chưa đạt. Fast Track xét từng lỗi và PM duyệt từng dòng ngay khi đồng bộ đủ. Supervisor chỉ đọc dòng đã được PM duyệt kể cả tuyến không có NORMAL. Nếu cần thi công lại, giữ nguyên mã lỗi, chuyển về kho NORMAL cho đợt sau.

**Ảnh mờ và truy nguồn.** Không thay bộ đã chốt. Đề xuất xác minh ở vòng mới trong cùng gói NORMAL. Khi chuyến đã đóng, PM mở FIELD khi tuyến rảnh. Với nguồn Reporter, dùng caseId + reportId + pointId. Với kết quả Crew độc lập, dùng sourceResultId + pointId. Không dựng báo cáo giả. Crew chỉ gửi verificationTargetId được cấp. Không dùng GPS để tự ghép. 

## RC4 · Danh sách thay đổi theo báo cáo

Nguồn là thư mục `drive-download-20261213T044814Z-1-001` do trưởng nhóm cung cấp. Giữ bản gốc và sửa trên bản sao đúng Template v2.

| Tệp | Việc cần sửa và cách kiểm |
|---|---|
| RP1 v1.3 | Cập nhật phần phạm vi mở rộng, trách nhiệm PM/Sup, ranh giới hệ thống và nguồn dữ liệu nếu bị ảnh hưởng. Không tự đưa Fast Track và offline vào phạm vi lõi đã đăng ký. |
| RP2 v1.2 | Bổ sung phụ thuộc giữa hợp đồng, dữ liệu, BE, hai FE và QA. Thêm rủi ro mất biên nhận, giao trùng và gói vượt bảo hành. Tiến độ thực tế phải có Git hoặc minh chứng, không lấy kế hoạch làm ngày hoàn thành. |
| RP3 v1.13 | Giữ CON-05 và 4 quy trình lõi. Giữ BR-09 100 m cho gợi ý. Viết riêng điều kiện điều phối 60 m, ảnh NORMAL 60/120, trạng thái trễ, chuyển người, quyền xem Fast Track, điều kiện chốt gói và gói vượt bảo hành. Nối UC, FR, BR, UI với ca kiểm tương ứng. |
| RP4 v1.1 | Bổ sung phiên bản chính sách, nguồn–điểm–lỗi, gói–dòng–vòng, biên nhận đồng bộ và khóa tuyến. Vẽ riêng nhánh hết hạn nhiệm vụ và hết bảo hành. Rà sequence và trạng thái của W28 → M10 → W30 → W31. Chỉ xác nhận cuối mới mở tuyến. Dùng Draw.io đen trắng, kiểm không đè chữ/dây, liên kết nguồn dưới hình, giữ một bản liền trước. |
| RP5 v1.6 | Sửa Word và cả hai workbook. Tách ca dự kiến, kết quả thực chạy và bằng chứng. Chưa có kết quả RC4 thì để chưa chạy. Không đưa 1.502 unit test hiện hành vào số ca tính năng mới đã đạt. |
| RP6 v1.9 | Viết theo từng vai trò. Minh họa màn B chỉ nhận, chờ đồng bộ, cảnh báo vị trí, bộ ảnh, PM trả D2, Sup chỉ xem Fast Track, làm lại sau hết bảo hành và xác nhận cuối. Đợi ảnh màn hình thật để ghi nhận đã triển khai. Xuất PDF lại từ Word đã duyệt. |
| RP7 v1.1 | Đồng bộ phạm vi và số liệu đã xác minh từ RP3–RP6. Phân biệt ứng viên AI với lỗi thật, ảnh với lỗi, kết quả mô phỏng với kết quả đã chạy. Không đổi benchmark do nhánh AI mới hơn. |

**Hai workbook RP5.** Trong `FA26SE219-RP5-Test-Cases-v1.6.xlsx`, `Commitment!C25` đang cho phép suy luận khi thiếu telemetry dùng được. Đối chiếu FR-15/BR-12 và sửa theo nghĩa chỉ cho chặng vào AI khi có dữ liệu định vị hợp lệ. Không bắt buộc SRT riêng nếu GPS nhúng đủ điều kiện. `Test Cases!A251:W305` còn trống, `X251:X305` đã có 55 công thức. Mục 6 bên dưới đã phân 55 ca TC-RG vào đúng vùng này. Không ghi chồng 19 ca A17–A35. Nếu cần dòng mới sau 305 phải mở rộng công thức, thống kê, bộ lọc và kiểm tra dữ liệu. Trong `FA26SE219-RP5-Unit-Test-v1.6.xlsx` có 29 sheet Function đánh số. Rà liên kết Functions đến hàng 38, Statistics đến hàng 39 và tổng hàng 41 khi thêm hàm.

## RC4 · Kế hoạch kiểm thử chung trước khi chuyển từ mock sang BE

**A18 thay thế · bắt buộc.** Dùng gói D1+D2 giao trong hạn, chuyển đồng hồ thử nghiệm qua ngày hết bảo hành. Thử cả trường hợp hết trước khi nhận và sau khi đã nộp. D1 đạt, PM trả D2. Kiểm cùng gói, cùng Crew đã nhận, cùng phiên bản chính sách, hạn vòng mới, D1 không phải làm lại. Thử giao chuyến khác phải bị từ chối. Nộp đủ D2 vòng hai, PM duyệt hết vẫn khóa, W31 mới trả tuyến. Gửi lại W31 sau khi tuyến có việc mới không được giải phóng khóa mới. Thử riêng nháp chưa giao và lỗi mới đã hết bảo hành để bảo đảm không mở rộng quyền.

| Ca trong RC4 | Liên hệ với TC-RG trong 04-DOCS | Cách bổ sung |
|---|---|---|
| A17 | 49–53 | Thêm trường hợp chỉnh hạn trước nhận, không đặt lại số lần đổi người. |
| A18 | 44, 55 | Thêm ca độc lập về bảo hành theo kịch bản trên. Bỏ kỳ vọng đóng có lý do. |
| A19, A20, A27–A29, A32, A35 | 30, 33–35, 42, 44, 55 | Bổ sung bộ thời điểm trước, bằng, sau hạn và mất phản hồi. Tách giờ làm, giờ gửi dòng và giờ nộp cả chuyến. |
| A21, A34 | 11, 37, 44 | Thêm hai biến thể xác minh lại có và không có Reporter. Gói còn khóa không mở chuyến song song. |
| A22–A24, A30–A31 | 17, 31–35, 42–43 | Thử 2/3, 3/3, 4/5, lặp nội dung dưới mã khác, dùng ảnh sai chuyến, thêm ảnh sau chốt và 0 phát hiện. |
| A25, A26 | 14–15, 26–28 | Thêm mức độ không điều khiển quyền sửa. Thử biên độ mở nứt riêng, không dùng công thức ổ gà cho vết nứt. |
| A33 | 14, 16 | Hai báo cáo cùng D1, chỉ R17 có thêm D2. Kiểm số đếm, quyền xem, thông báo và heatmap sau khi tách. |

Các liên hệ trên là đề xuất truy vết, không khẳng định các ca trùng hoàn toàn. Giữ A01–A16. Thêm kiểm tra riêng cho tuyến chỉ có Fast Track, lỗi Fast Track phát sinh trong NORMAL bị chuyển sang kho, mã máy khác mã BE sau khi mất phản hồi, hai giao dịch nhận/chuyển đồng thời, hai PM giao cùng tuyến, máy A gửi lại sau chuyển và tải tệp hết hạn khi gói còn mở.


**Bổ sung ca RC4** · Đọc [05-ACCEPTANCE.json](05-ACCEPTANCE.json). A36–A41 kiểm quyền xem Fast Track, lỗi mới trong NORMAL, phục hồi biên nhận, xác minh độc lập, tranh chấp chuyển và mốc giao. A42–A49 kiểm phát hành, phản ánh, AI, từ chối, Drone, phiên bản kế hoạch và nguồn ký. Ghép theo nghiệp vụ vào TC-RG đã có, chỉ thêm hàng khi chưa có ca tương đương. Không cộng 49 kịch bản vào số test đã chạy.

**Hình và minh chứng** · Giữ đúng template riêng từng RP, tên Business Flows và Entity Lifecycle theo quy ước nhóm. Với Activity Diagram dùng một đầu và một kết thúc theo quy ước nhóm, tách luồng có điều kiện thành hình con nếu cần, tránh nút merge và hình thoi trống. Không ép hai luồng thay thế cùng đi vào một action. Vẽ trong Draw.io, đen trắng, soát tên, số hình, liên kết chỉnh sửa, dây, nhãn và vùng in cả Word lẫn PDF. Đây là quy ước trình bày của nhóm.

## Quy tắc chốt ngày 14/12/2026

**Hết hạn khi chưa nộp** · PM và Supervisor thấy “Crew trễ hạn · Chưa nộp”. Giữ nguyên Crew và khóa tuyến. Không tự kết thúc, thu hồi, đổi người hoặc giao việc Crew khác trên cùng tuyến. Không tạo dữ liệu nộp thay Crew. Các tuyến khác hoạt động bình thường.

| Sự kiện | PM và Supervisor thấy gì | Được giao việc Crew mới cùng tuyến? |
|---|---|---|
| Quá hạn, máy chưa gửi hoặc chỉ có biên nhận từng dòng | Trễ hạn, chưa nộp đủ | Chưa |
| Crew nộp đủ khảo sát, đo hoặc xác minh, máy chủ xác nhận kết thúc | Đã nộp, kèm dấu trễ nếu qua hạn | Có, kể cả khảo sát hợp lệ có 0 lỗi |
| Crew nộp đủ gói NORMAL | Đã nộp, PM được duyệt từng lỗi | Chưa |
| PM trả một lỗi NORMAL | Làm lại đúng lỗi đó với cùng Crew, giữ các dòng đạt | Chưa |
| PM duyệt hết, chờ Supervisor | Chờ xác nhận hoàn tất | Chưa |
| Supervisor xác nhận hoàn tất NORMAL | Đã hoàn tất, giữ lịch sử trễ từng vòng | Có |

**Nộp sau hạn** · Vẫn lưu dữ liệu hợp lệ và tiếp tục quy trình duyệt. Quá hạn không bắt Crew xin gia hạn để nộp. Lịch sử có hạn của vòng, thời điểm thực hiện, thời điểm nhận và lý do nếu có. Không bắt nhập lý do, không có bước duyệt trễ. Giao diện phân biệt “đã nộp trễ” với “thi công trễ”. Chưa xác minh được lúc làm thì không quy kết Crew thi công trễ. Lỗi sai người, sai nguồn, thiếu ảnh hoặc GPS không đạt vẫn xử lý theo quy tắc riêng.

**Làm lại khi quá hạn** · PM trả đúng lỗi NORMAL kèm lý do và đặt hạn cho vòng mới. Giữ gói, Crew, chính sách, lịch sử và khóa tuyến. Crew tải vòng mới online. Nếu chưa ai nhận việc thì PM có thể chỉnh hạn cùng nhiệm vụ mà không tăng lượt chuyển. Gia hạn không tự kéo dài bảo hành.

| Hồ sơ Crew | Số ảnh tối thiểu cho mỗi lỗi | Cách tính |
|---|---|---|
| Khảo sát hoặc đo | 3 ảnh hiện trường | Từng lỗi giữ một điểm gốc và nhiều ảnh. Không cộng gộp giữa lỗi |
| Sửa Fast Track hoặc NORMAL | 3 ảnh trước và 3 ảnh sau | Dùng lại bộ trước vừa chụp cùng lỗi, cùng lần đi, trước thi công. Đo rồi sửa ngay cần tối thiểu 6 ảnh khác nhau |
| Quay lại ở chuyến hoặc lần sửa khác | 3 trước mới và 3 sau mới nếu thi công | Ảnh cũ chỉ để tham chiếu. Không dùng ảnh sau làm ảnh trước |
| Khảo sát không có phát hiện | Không bắt ảnh cho lỗi không tồn tại | Điểm xác minh được giao vẫn phải có kết quả theo từng điểm |

Cho chụp nhiều hơn mức tối thiểu. Kiểm rõ ảnh tại chỗ trước khi chốt. Sau khi chốt không cho nộp thêm hoặc thay ảnh của Crew. Đồng bộ lại đúng ảnh đã chụp offline vẫn được. Quy tắc này không thay đổi quyền bổ sung báo cáo của Reporter hoặc nộp bù chặng của Drone Operator.

**Phân biệt** · Nghiệp vụ ở trên là yêu cầu đích. Tên trường, mã lỗi, luồng xác minh lại và thao tác API mới dưới đây là đề xuất triển khai. Giữ mức nghiêm trọng riêng cho từng lỗi để PM lọc và ưu tiên. PM đánh giá khi xác nhận hoặc hậu kiểm. Crew và Reporter không nhập. Không dùng mức nghiêm trọng thay trạng thái tiến độ hay kết quả kiểm tra Fast Track.

## Hướng dẫn cập nhật lần này trước khi đọc các bảng chi tiết

Ưu tiên quy tắc ngày 14/12 nếu gặp mô tả cũ trong phần đối chiếu. Chỉ sửa các phần nêu dưới đây khi thực hiện đợt cập nhật báo cáo. Không ghi tính năng đích thành kết quả kiểm thử thực tế.

| Báo cáo | Vị trí cần mở | Thay đổi và tiêu chí đối chiếu |
|---|---|---|
| RP1 | Phạm vi, mục tiêu, vai trò và Context Diagram | Crew gửi kết quả hiện trường kèm bộ ảnh. PM và Supervisor xem tiến độ và trễ. Không thêm tác nhân mới hoặc luồng nộp bù ảnh Crew. Giữ bổ sung của Reporter |
| RP2 | Kế hoạch, phụ thuộc, rủi ro và kiểm thử | Tách việc camera offline, lưu bền, tải lại đúng ảnh, khóa tuyến, đồng hồ và kiểm tra quyền. Đưa rủi ro chậm đồng bộ và ảnh mờ vào kế hoạch. Không tự sửa lịch sử Gantt |
| RP3 | Business Flows, Use Cases, FR/BR, UI-16–18, UI-24–25, phần 4.4 Entity Lifecycle | Vẽ rõ nộp từng dòng và nộp kết thúc. Thêm nhánh quá hạn vẫn nộp và vẫn giữ tuyến. Trễ là thuộc tính lịch sử, không phải final state. Xóa chức năng tải bù ảnh Crew sau chốt. Thêm bộ đếm 3, 3+3 và dùng lại ảnh cùng chuyến. Tách giai đoạn xác minh khỏi sửa lại. Giữ một đầu và một cuối theo quy ước nhóm, không dùng hình thoi gộp rỗng |
| RP4 | Mục 2.2, bảng 10B và bảng dữ liệu thi công, 3.1 bảng 11E/F/J, sequence nộp và hậu kiểm | Bổ sung hạn theo vòng, giờ hoàn thành, giờ nhận, lý do tùy chọn, khóa tuyến, mã nguồn ảnh theo lần và giai đoạn. Ràng buộc nhiều ảnh một lỗi, không dùng số ảnh làm số lỗi. Thể hiện luồng retry và giao dịch trả khóa. Không nhả tuyến khi hết giờ |
| RP5 | Test Cases, Unit Test, traceability, dữ liệu thử | Giữ mã cũ, thêm các ca A17–A35 ở phần kiểm thử mới. Liên kết tới BR/FR thực tế sau khi đánh số. Thử ngưỡng 2/3, 3/3, 4/3, 4 trước + 2 sau, trùng tệp, ảnh chuyến khác, trễ khi offline, đúng hạn nhưng retry trễ, chưa nộp đủ và kiểm tra vai trò. Để trạng thái chưa chạy tới khi có log |
| RP6 | Hướng dẫn Crew, PM và Supervisor, hình minh họa | Camera có bộ đếm và xem lại trước khi khóa. Minh họa trạng thái lưu máy, nộp đủ và chờ duyệt. Thêm ví dụ 17 giờ đến hạn, 19 giờ nộp. PM nhìn thấy trễ, không cần duyệt ngoại lệ. Phân biệt trả đúng lỗi thi công với trả toàn bản kế hoạch |
| RP7 | Tổng hợp chức năng, kết quả, giới hạn và minh chứng demo | Chỉ lấy số liệu đã chạy từ RP5, ảnh thật từ RP6. Demo cùng tuyến bị khóa khi trễ và mở đúng mốc. Tách số lỗi, số tệp và số lần gửi lại. Không nhận số ca mock là số ca đã đạt |

**Câu đề xuất cho SRS** · Each surveyed or measured defect requires at least three distinct on-site photos. Each repair requires at least three before and three after photos. The same defect’s pre-repair photos from the current visit may be reused. Late submissions remain admissible. The system records lateness for the Project Manager and Supervisor. A missed deadline never releases the route. For NORMAL repairs, the route remains reserved until the Supervisor confirms completion.

**Kiểm đồng nhất** · Giữ tên bảng và định dạng Template v2, đối chiếu từng hình Draw.io với phần chữ. Không dùng ảnh giả thay minh chứng. Phần bổ sung báo cáo Reporter và nộp lại clip không thuộc quy tắc khóa ảnh Crew. Khi xác minh trên mã nguồn, xem kỹ các mốc 24 giờ, 72 giờ và đường tải ảnh sau đã nêu ở mục 11.


**FA26SE219 · 14/12/2026 · RG-1214-RC4 · Bản bàn giao**  
Nguồn đối chiếu là 15 tệp trong thư mục nguồn `drive-download-20261213T044814Z-1-001`, 16 ý điều chỉnh và các quyết định tiếp theo về phân công Crew, GPS, Fast Track cùng bản rà BE lịch sử (mục 7). Bản rà BE dùng nhánh `anh` tại `add85b31`, cùng nội dung cây mã với `origin/develop` tại `d6bfe162`. Các phần chịu tác động đã được đối chiếu thêm tại `355e70da` trên `origin/develop` ngày 13/12/2026. Khi hai tài liệu khác nhau về nghiệp vụ, ưu tiên các quyết định mới nhất bên dưới. Phần giới hạn theo vùng trong bản rà BE cũ đã được thay thế.

**Phạm vi** · Đây là hướng dẫn cho người soạn tài liệu, BE, Web, Mobile và kiểm thử. Chưa sửa file gốc, Figma, Draw.io, mã nguồn hay dữ liệu. Các mã bổ sung, tên nút, trạng thái mô tả và câu tiếng Anh bên dưới đều là đề nghị biên tập. Không dùng chúng để khẳng định đã triển khai.

**Đọc trước** · [Mục 15 — quy ước API và dữ liệu mới](#api-db-rc4) · [Mục 14 — ổ gà nhỏ](#pothole-gate) · [Bản rà soát liên nhóm](00-READ-ME.md)

**Đọc theo việc cần làm** · **[6 nhãn AI, chính sách theo giờ giao và bảng Fast Track](#ft-six)** · **[Bàn giao 8 nội dung và quy tắc khóa mới nhất](#handoff-final)** · [Trang Phê duyệt gói](#approval-web) · [Nộp lại clip](#clip-retry) · **[Rà soát cuối và điểm cần sửa trước khi ghép hệ thống](#readiness)** · **[Chia việc Docs, BE, Web và Mobile](#parallel)** · [Luồng và mục 4](#flow) · [Chuyển nhân sự và phản hồi FE](#handover) · [GPS](#gps) · [RP1–2](#r12) · [RP3](#r3) · [RP4](#r4) · [RP5 và Excel](#r5) · [RP6](#r6) · [RP7 và slide](#r7) · [Kiểm tra trước khi sửa BE](#done)

- **TARGET_CONFIRMED** là nghiệp vụ bạn đã chốt. Phiếu đăng ký vẫn quyết định cách gọi MVP và phần mở rộng trong hồ sơ học phần.
- **CURRENT_VERIFIED** là nội dung đọc được trong bộ hồ sơ hoặc hành vi có bằng chứng tại bản rà BE. **HISTORICAL** là kết quả tại phiên bản cũ.
- **PROPOSED** là cách cụ thể hóa để nhóm duyệt. **UNKNOWN** là điểm thiếu quyết định hoặc chưa có bằng chứng. Chỉ ghi kết quả thực thi sau khi chạy bản tương ứng.

**Thứ tự ưu tiên** · Bản này tổng hợp các quyết định mới nhất. Các bản 5 vấn đề, 6 vấn đề và phương án rút gọn là lịch sử phân tích. Bỏ các đề xuất cũ về hạn mức theo vùng, cho PM duyệt dữ liệu A gửi trễ, xin duyệt Fast Track từng lỗi trước khi sửa và yêu cầu xác minh cuộc gọi riêng. PM phải thiết lập và phát hành đủ bộ chính sách trước khi tạo hoặc giao nhiệm vụ Crew. Crew nhận online một lần cho toàn nhiệm vụ rồi tải đủ dữ liệu trước khi làm offline. PM bị khóa tạo, chỉnh hoặc phát hành policy mới khi còn bất kỳ nhiệm vụ Crew nào có thể sử dụng policy hiện hành, kể cả đang chờ đồng bộ. Sau khi mọi nhiệm vụ liên quan đã đóng và không còn hồ sơ có thể dùng policy đó, PM mới được tạo và phát hành revision kế tiếp. Mỗi nhiệm vụ giữ revision có hiệu lực lúc giao lần đầu. Quy tắc này thay thế các đề xuất cũ cho phép phát hành khi task còn hoạt động.

**Bản chốt sau phản hồi FE** · [Quyền đổi Crew](#handover) · [Thời điểm PM duyệt](#review-gate) · [Vị trí Reporter và Crew](#gps) · [Ảnh trước và sau sửa](#gps-proof) · [Ca đối chiếu liên nhóm](#parallel). Các kết luận này thay thế phương án bàn giao công việc đang dở. PM dùng cùng một popup khi A đang chờ nhận hoặc đã từ chối lần đầu.

**GPS · Quyết định mới nhất** · Reporter chỉ được điều phối trong phạm vi 60 m tính từ tim tuyến và giữa hai đầu tuyến. Với ảnh hoàn công NORMAL, Mobile phải kiểm tra vị trí trước khi cho nộp. Đã chốt ngưỡng tính từ lỗi gốc. Đến 60 m nộp bình thường, trên 60 m đến hết 120 m nộp kèm cảnh báo, trên 120 m chỉ lưu nháp. Xem [bảng xử lý](#gps-proof).

**Chốt bổ sung ngày 13/12 · TARGET_CONFIRMED** · Tất cả nhiệm vụ Crew phải nhận online. Cùng một tuyến phải xếp lần lượt khảo sát hoặc đo rồi mới giao sửa. Từ lúc giao NORMAL đến khi Supervisor xác nhận hoàn tất, tuyến vẫn bị khóa dù Crew đã nộp đủ hoặc PM đã duyệt đủ. Thiếu chính sách dù chỉ một loại lỗi thì chặn tạo và giao mọi nhiệm vụ Crew trong dự án. Chỉ giao NORMAL khi mọi lỗi đều thi công được, không tách dòng để duyệt thiếu. Fast Track dùng suốt thời hạn nhiệm vụ nếu chính sách và bảo hành còn hiệu lực, bỏ trần thi công 24 giờ. Chi tiết tại [mục 11](#readiness). Dự án dùng một chính sách có phiên bản cho sáu nhãn cố định. Supervisor chỉ xem danh mục. Xem [mục 13](#ft-six). **Chốt mới nhất** · Có xét Fast Track cho ổ gà nhỏ. PM cấu hình giới hạn dài, rộng, sâu và thể tích. Bắt buộc đạt đồng thời cả bốn và toàn bộ checklist kỹ thuật.

### Đối chiếu đủ 16 ý của lần chốt này

| Ý | Nội dung người soạn phải giữ | Đọc trước | Đối chiếu sau |
|---|---|---|---|
| 1 | Không cần tạo trước nhiệm vụ sửa Fast Track | RP3 BR-31, UC-28 | RP4 SD16, RP6 3.4 |
| 2 | Báo B từ màn đo và màn sửa, chỉ Fast Track được sửa ngay | RP3 BR-32, FR-31 | TC-RG-19…21 |
| 3 và 7 | Chất lượng GPS điện thoại tối đa 60 m cho cả Reporter và Crew | Mục 2, BR-25 | TC-RG-05…09, 22, 43 |
| 4 | Kết quả chuyến xác minh về đúng Case của PM | Mục 1.1, FR-39 | TC-RG-11…13 |
| 5 | Một dòng bị trả thì trả nguyên đợt NORMAL | BR-35, FR-41 | TC-RG-39…40 |
| 6 | Khảo sát độc lập toàn tuyến bảo hành, 0..n lỗi trong hành lang 60 m, giới hạn hai đầu | BR-29, 45, FR-30 | TC-RG-17…18 |
| 8 | Bàn giao công thức cho Mobile, gửi lại m³ và số đo | RP4 mục 3.3 | TC-RG-26…29, 48 |
| 9 | Giữ từng nguồn, tiến độ theo lỗi thật | BR-10, 11, 36 | TC-RG-14…16 |
| 10 | Một nhiệm vụ bay tổng, bốn chặng chính cho ví dụ 10 km | BR-28, FR-42 | TC-RG-01…04 |
| 11 | Bản đồ mật độ đếm lỗi thật | BR-38, FR-37 | TC-RG-14…15, 46 |
| 12 | Báo lý do, bổ sung rồi đánh giá lại vị trí | BR-26, FR-38 | TC-RG-07…10, 47 |
| 13 | Một mã báo cáo có thể theo dõi hai lỗi | BR-36, FR-40 | TC-RG-16 |
| 14 | Kho theo tuyến, đo và xử lý Fast Track trước, PM hậu kiểm, sau đó trình NORMAL | Mục 1, UC-24…31 | TC-RG-37…44 |
| 15 | Quan sát hư hỏng mới trong tuyến cách gốc >60 m tách B, giữ nút chụp và vòng tham chiếu, ảnh NORMAL vẫn gắn lỗi gốc, cảnh báo khi trên 60 m đến 120 m, chặn nộp khi trên 120 m | Mục 2 và 9.1 | TC-RG-22, 43 |
| 16 | Một chính sách cho toàn dự án, đủ sáu nhãn. Kiểm trước tạo và giao việc Crew. Giữ phiên bản tại lần giao đầu cho suốt nhiệm vụ. Supervisor chỉ đọc danh mục | BR-30, FR-32 | TC-RG-23…25, 45 |

<a id="flow"></a>
## 1. Luồng chung để tất cả các báo cáo kể cùng một câu chuyện

**Cách đọc ví dụ** · A, B, C là mã lỗi trong các ví dụ nghiệp vụ. Trong phần chuyển nhân sự, A và B là hai Crew. Khi cần nhắc cả người lẫn lỗi, dùng D1, D2 cho mã lỗi.

**Điểm chốt** · PM giao khảo sát toàn tuyến hoặc giao đo các điểm trong kho. Crew xét Fast Track tại chỗ. PM duyệt từng kết quả khảo sát và Fast Track ngay khi dòng đó đồng bộ thành công. Supervisor chốt nguyên phiên bản kế hoạch NORMAL trước thi công. Sau thi công NORMAL, PM đợi Crew nộp đủ cả gói mới duyệt từng lỗi. Sau khi tất cả dòng NORMAL đạt, Supervisor xác nhận hoàn tất mới mở tuyến.

### Quy tắc phân công và tính khối lượng đã chốt · TARGET_CONFIRMED

| Phạm vi | Quy tắc | Phản hồi cho PM |
|---|---|---|
| Khảo sát mặt đường bằng Crew | Trên một tuyến, tại cùng thời điểm chỉ có một nhiệm vụ khảo sát đang được giao cho một Crew. Khảo sát toàn tuyến bảo hành, ghi nhận 0..n lỗi cách tim tuyến tối đa 60 m trong giới hạn hai đầu. Bỏ qua lỗi ngoài tuyến. Không tách thành nhiều nhiệm vụ song song trên từng đoạn | Nếu đã có chuyến đang hoạt động, hiển thị mã chuyến và Crew phụ trách. Cho mở chuyến đó. Khi chuyến kết thúc hợp lệ và tuyến không có gói sửa đang thực hiện, có thể tổ chức đợt khảo sát sau |
| Sửa chữa NORMAL | PM chỉ giao toàn bộ gói đã duyệt cho đúng một Crew sau khi kết thúc khảo sát hoặc đo trên tuyến và kiểm tra mọi dòng đều thi công được. Mọi lỗi thuộc gói dùng chung Crew phụ trách, nhưng từng lỗi có ảnh, tiến độ và kết quả riêng | Chọn Crew một lần ở cấp gói. Không có ô chọn Crew riêng ở mỗi dòng. Chỉ chuyển toàn gói khi A chưa nhận, kể cả A đã từ chối lần đầu. Chờ gói nộp đủ mới mở duyệt từng lỗi. Chỉ mở tuyến khi Supervisor xác nhận hoàn tất |
| Fast Track tại hiện trường | Mobile so từng lỗi với chính sách đã tải. Xét A và B độc lập, kể cả B mới phát hiện khi đang sửa A. Không dùng tổng số lỗi hoặc tổng m³ của tuyến, vùng hay ngày để chặn sửa | Sau đồng bộ, PM xem số lỗi và tổng khối lượng theo tuyến hoặc gói, mở được từng dòng. Số tổng chỉ phục vụ giám sát. Một lần gửi lại không tăng tổng |

**Ví dụ kiểm thử phép cộng, chỉ dùng cho công thức thể tích giả lập.** Ba lỗi cùng đạt chính sách có thể tích 0,006, 0,004 và 0,005 m³. Crew có thể xử lý cả ba khi mất mạng. Sau khi nhận đủ, PM thấy 3 lỗi và 0,015 m³. Gửi lại hồ sơ thứ hai vẫn là 3 lỗi và 0,015 m³. Nếu chỉ hai lỗi đầu đã đồng bộ, PM mới thấy 2 lỗi và 0,010 m³. Không suy đoán lỗi thứ ba từ dữ liệu chưa gửi. PM được duyệt ngay hai dòng Fast Track đã đủ hồ sơ. Nếu hai dòng là kết quả thi công NORMAL trong gói ba lỗi, PM chỉ xem tiến độ 2/3.

**Cách hiểu phạm vi** · Quy tắc khảo sát áp dụng cho Crew trên tuyến, tách khỏi các chặng của Drone Operator. Không mặc định người khảo sát phải là người được giao gói sửa sau đó. Một lần giao lại thay người phụ trách hiện tại, không tạo hai người cùng có quyền thực hiện. Mỗi nhiệm vụ chỉ được chuyển một lần. Với gói NORMAL, áp dụng giới hạn trên toàn gói, không cấp lại lượt theo số dòng. Từ lúc giao đến khi kết thúc, nhiệm vụ giữ chỗ trên tuyến kể cả khoảng chờ chọn B sau khi A từ chối. Chỉ trong khoảng A từ chối và B chưa nhận thì cả hai chưa được thực hiện. Gói NORMAL giữ tuyến đến khi Supervisor xác nhận hoàn tất.

```text
Tuyến đường của dự án
├── Reporter → Supervisor kiểm vị trí và điều phối → PM xác minh
├── Drone → từng clip đạt GPS → AI đề xuất khung hình → PM duyệt
└── PM kiểm đủ bộ chính sách → Crew nhận online → khảo sát toàn tuyến → 0..n lỗi trong phạm vi → từng dòng đồng bộ về PM
                ↓
Kho công việc theo tuyến · giữ nguồn riêng · theo dõi từng lỗi thực tế
                ↓
PM kiểm đủ bộ chính sách và tuyến trống → chọn nhóm cần đo → Crew nhận online, tải tuyến và chính sách → đo từng lỗi
├── Đạt Fast Track → ảnh trước + GPS → sửa → Hoàn thành → ảnh sau
│   ├── Đồng bộ đủ dòng → PM chấp nhận → Supervisor chỉ xem
│   └── PM yêu cầu sửa lại → đưa đúng lỗi đó sang NORMAL
├── Không đạt → lưu số đo và lý do → đưa vào diện xem xét NORMAL
└── Thiếu ảnh → kiểm và chụp lại tại chỗ trước khi chốt từng lỗi
                ↓
PM lập phương án NORMAL → Supervisor xem từng dòng, chốt cả đợt
├── Trả một dòng → trả toàn đợt → PM trình lại đầy đủ phiên bản mới
└── Duyệt đủ, chính sách đủ, tuyến trống → một Crew nhận online cả gói → nộp đủ → PM kiểm từng lỗi → Supervisor xác nhận → mở tuyến
```

**Sơ đồ phân công Crew** · Dùng cho cả chuyến khảo sát, nhiệm vụ đo và gói NORMAL.

```text
PM kiểm đủ bộ chính sách và tuyến trống → giao lần đầu cho Crew A · 0/1
├── A nhận online thành công → khóa đổi ngay → tải đủ dữ liệu → có thể làm offline
├── A còn chờ nhận → PM có thể chọn B
└── A từ chối → chờ PM chọn B · vẫn 0/1
                         ↓
                 Một popup xác nhận
                 ├── Hủy → giữ nguyên tình trạng và số lượt
                 └── Xác nhận → toàn nhiệm vụ sang B · 1/1
                                 └── B chỉ có thể nhận online → tải đủ dữ liệu → B thực hiện
```

**Ba danh sách PM cần phân biệt**

| Danh sách | Chứa gì | Khi nào được chuyển tiếp |
|---|---|---|
| Kho công việc theo tuyến | Các điểm cần kiểm tra, lỗi đã xác nhận và nguồn kèm theo. Có thể lọc theo dự án, tuyến, nguồn, trạng thái và Crew | Chọn nhiều điểm cho một chuyến đo. Chưa tạo lệnh sửa cho từng lỗi |
| Kết quả sau đo | Từng lỗi có số đo, kết quả xét chính sách, ảnh và trạng thái riêng. Lỗi mới do Crew phát hiện xuất hiện cùng chuyến, có nhãn riêng | PM duyệt từng kết quả đã đồng bộ đủ, xử lý Fast Track và phân loại phần còn lại trước khi trình kế hoạch của nhóm đã chọn |
| Hồ sơ trình Supervisor | Tab NORMAL có phương án, khối lượng, vị trí và ảnh từng lỗi. Tab Fast Track có kết quả PM đã duyệt, chỉ đọc | Chỉ NORMAL được tính vào điều kiện duyệt đợt. Nếu tất cả đều được PM duyệt Fast Track thì không tạo đợt NORMAL rỗng |

**Ví dụ để kiểm tra mọi sơ đồ.** PM giao đo A và C. Crew thấy thêm B trong tuyến trong lúc đo A. A đạt và PM chấp nhận sau sửa. B đạt, đã sửa nhưng PM yêu cầu làm lại. C không đạt ngưỡng. Kết quả phải là A chỉ hiển thị cho Supervisor xem, B và C nằm trong kế hoạch NORMAL. Nếu Supervisor trả C thì cả B và C chưa được giao sửa. PM sửa nội dung C rồi trình lại đủ B và C. Không bắt Crew đo lại A hoặc xin duyệt Fast Track lần hai. Nếu phát hiện D khi đang thi công NORMAL, D đi theo quy trình lỗi mới, không tự thêm vào bản kế hoạch đã duyệt.

### 1.1. Mục 4 bạn hỏi · Vì sao khảo sát xong mà PM vẫn có thể bị kẹt?

Theo thứ tự 5 mục P0 và 7 mục P1 trong bản rà trước, ý 4 tương ứng P0.4, nói về **đưa kết quả xác minh trở lại đúng hồ sơ Reporter**. Không phải bước xin phép sửa Fast Track.

Ví dụ R17 báo ổ gà. Supervisor chuyển hồ sơ K17 cho dự án P. PM cử Crew kiểm tra bằng FIELD. Crew đo A, nộp ảnh và kết thúc chuyến. Nếu dữ liệu chỉ cho biết chuyến đã xong mà không cho biết **K17 đã được kiểm tra và kết quả là gì**, PM vẫn có thể gặp `409 source_not_ready` lúc kết luận K17. Với DRONE cũng vậy. [Điều kiện kết luận trong BE](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs#L158-L164) và [kiểm thử khi chưa có kết quả nguồn](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.ApiTests/Cases/Huy01CaseSqlTests.cs#L94-L105) là mốc đối chiếu. Không đổi phương thức sang kiểm tra thủ công chỉ để vượt lỗi.

**Luồng đã chốt** · PM bấm “Giao xác minh” ngay trong K17. Hệ thống tự mang theo mã K17, dự án, phiên bản và lần giao. Crew đồng bộ riêng kết quả FIELD tại điểm được giao hoặc PM duyệt kết quả DRONE. Hệ thống tự đưa kết quả về K17 của R17. Khi mở lại K17, PM thấy kết quả tự cập nhật và bấm “Kết luận”. Không buộc Crew chọn lại báo cáo hay tạo công việc thứ hai.

| Kết quả đúng vị trí được giao | Điều PM nhìn thấy | Xử lý K17 |
|---|---|---|
| Có lỗi A được xác minh | Ảnh, vị trí, A và kết quả đo hoặc quyết định duyệt AI | Kết luận có lỗi, tiếp tục theo dõi A. Chưa thông báo đã sửa |
| Đã kiểm tra đúng vị trí, không thấy lỗi | Xác nhận đã kiểm tra, lý do và bằng chứng | PM có thể kết luận không phát hiện lỗi, công bố lý do phù hợp |
| Clip chưa phủ vị trí, chưa đồng bộ hoặc chỉ thấy B khác A | Phần thiếu cụ thể, người cần bổ sung | Giữ K17 chờ xác minh. B được ghi riêng, không tự đóng K17 |
| Chuyến khảo sát độc lập không có lỗi | Chuyến hoàn thành với 0 lỗi | Không tự kết luận bất kỳ báo cáo nào gần đó |
| Kết quả trùng, sai dự án hoặc phân công đã kết thúc | Chỉ trả biên nhận trùng nếu người gọi vẫn có quyền. Từ chối dữ liệu sai phạm vi hoặc từ phân công cũ | Không ghi đè lần giao mới, không công bố hai lần, không chuyển hồ sơ bị từ chối cho PM duyệt |

**Một báo cáo có hai lỗi** · Giữ một mã Reporter. Ví dụ R17 có A đã hoàn tất và B đang chờ NORMAL thì hiển thị “1/2 lỗi đã hoàn tất”. Chỉ phát thông báo hoàn tất khi cả hai xong. Nếu một dòng được kết luận không có lỗi, đề xuất đóng dòng đó với lý do riêng, hiển thị “Đã xử lý báo cáo” khi tất cả dòng có kết luận cuối, tránh báo đã sửa một lỗi không tồn tại. Không công bố ảnh nội bộ hoặc danh tính nguồn khác.

### 1.2. Các điều phải bỏ trong bản mô tả cũ

- [ ] Bỏ yêu cầu có sẵn lệnh sửa Fast Track, có hạng mục `CONDITIONAL_FT` mới được xét hoặc xin PM duyệt từng lỗi trước khi sửa. Vẫn phải có Crew đang thực hiện công việc hợp lệ và chính sách áp dụng. Không mở quyền sửa tùy ý ngoài công việc.
- [ ] Bỏ nhánh “B đã sửa → máy chủ tạo nhiệm vụ con để Crew sửa B”. Khi đồng bộ chỉ ghi nhận lần đã làm, ảnh, số đo và trạng thái cho PM duyệt ngay khi dòng đó đồng bộ đủ. Không làm mất trường hợp B chỉ mới ghi nhận.
- [ ] Bỏ cách giao NORMAL ngay khi Supervisor đánh dấu đạt một dòng. Bỏ yêu cầu Supervisor phê duyệt hay trả lại Fast Track. PM yêu cầu sửa lại Fast Track thì chuyển cùng mã lỗi sang NORMAL và giữ lịch sử.
- [ ] Bỏ phương án cho tạo chuyến chỉ ghi nhận khi thiếu chính sách. Kiểm đủ mọi loại trước khi tạo hoặc giao nhiệm vụ Crew, kể cả chuyến chưa biết sẽ phát hiện loại lỗi nào. [Xem cách điều hướng](#policy-gate).
- [ ] PM chỉ lập hoặc phát hành revision mới sau khi không còn nhiệm vụ Crew nào có thể dùng revision hiện hành, kể cả nhiệm vụ đang chờ đồng bộ. Nhiệm vụ cũ giữ revision lúc giao đầu và không sửa đè revision đã phát hành. Drone độc lập không cần policy Crew.
- [ ] Bỏ “điểm tiếp cận” của Operator khỏi biểu mẫu, điều hướng, hình và demo. Đích chỉ đường là tuyến, đoạn được giao hoặc dự án nếu chưa chọn đoạn.
- [ ] Bỏ mọi hàm ý cứ hai điểm gần nhau là một lỗi. PM nhóm để giao đi đo, không xóa nguồn. R1 + AI1 có thể cùng chỉ A, R2 + Crew1 cùng chỉ B. Nếu B hoàn toàn mới thì không lấy R2 làm nguồn khi chưa có đối chiếu. Sau nghiệm thu, phát hiện mới lập phiếu mới độc lập.

<a id="handover"></a>
### 1.3. PM chỉ đổi Crew trước khi nhận việc · phản hồi FE ngày 13/12

**Không chuyển việc đang làm.** Chỉ PM được đổi người tối đa một lần trên nhiệm vụ hoặc gói. Crew A còn chờ nhận hoặc đã từ chối lần giao đầu đều có thể được thay. A đã nhận thì khóa đổi ngay, kể cả chưa bấm bắt đầu. Không có luồng bàn giao phần đã làm. Chuyển dữ liệu ngoại tuyến đã ký là chức năng riêng.

| Tình huống | Ai thao tác | Trách nhiệm và bằng chứng |
|---|---|---|
| Chuyển nhân sự thực hiện (Reassign) | PM chọn B và bấm “Xác nhận chuyển” trên một popup duy nhất | Kết thúc phân công A nếu còn hiệu lực, tạo phân công B trên cùng nhiệm vụ. B phải bấm Nhận nhiệm vụ. Sau khi nhận và bắt đầu hợp lệ, B tự tạo bằng chứng cho toàn bộ gói được giao lại |
| Chuyển gói đã ký (Signed Offline Handover) | Quy trình chuyển dữ liệu riêng được Supervisor cấp quyền, thiết bị và người nhận hợp lệ | Giữ nguyên người ký, thiết bị nguồn, mã nhiệm vụ và mã phân công gốc. Không tự thay Crew, không được chuyển bằng chứng của A thành của B. Không dùng thao tác này trong màn chuyển nhân sự |
| Mất mạng rồi gửi lại, không đổi Crew | Chính Crew đang phụ trách | Nếu phân công vẫn hiệu lực, xét các quy tắc nộp và gửi trùng hiện có. Mất mạng không tự động làm mất phân công |

#### Nghiệp vụ đích · Yêu cầu đã chốt và đề xuất thực hiện

**Đã chốt** · PM chọn Crew B. Hệ thống hiện một popup và chuyển nhiệm vụ ngay khi PM bấm **Xác nhận chuyển**. Thao tác này đồng thời xác nhận PM đã liên hệ Crew A và đã thống nhất với Crew B nhận nhiệm vụ. Không có ô chọn, trường nhập lý do, trạng thái cuộc gọi, bước xác minh liên hệ hay phê duyệt tiếp theo. Khi PM chuyển, Crew A không cần xác nhận thêm trên ứng dụng.

> **Chuyển nhiệm vụ từ Crew A sang Crew B?**
>
> Khi bấm **Xác nhận chuyển**, bạn xác nhận đã liên hệ với Crew A và thống nhất với Crew B về việc nhận toàn bộ nhiệm vụ.
>
> **Mỗi nhiệm vụ chỉ được đổi Crew 1 lần. Sau khi chuyển, bạn sẽ dùng hết 1/1 lượt.**
>
> [Hủy]　[Xác nhận chuyển]

Thay Crew A và Crew B bằng tên thực tế. **Hủy** hoặc đóng popup chỉ quay lại màn hình trước, giữ nguyên phân công và lượt đổi. **Xác nhận chuyển** gửi một yêu cầu chuyển duy nhất. Hệ thống không lưu kết quả liên lạc riêng.

1. **Xem quyền trước khi chọn.** A được Nhận hoặc Từ chối lần đầu. Khi A từ chối, kết thúc phân công A, giữ nhiệm vụ để PM chọn B. Từ chối chưa dùng lượt đổi. PM chỉ chọn B khác A khi nhiệm vụ chưa từng được nhận, còn 0/1 lượt, đang chờ A hoặc A đã từ chối. B không có nút Từ chối. Nếu 1/1, hiện “Đã dùng hết 1/1 lượt đổi Crew”. Nếu đã nhận, hiện “Crew đã nhận nhiệm vụ nên không thể chuyển”.
2. **Chuyển tối đa một lần.** Lần giao đầu không tính lượt đổi. Khi PM xác nhận, BE kiểm tra quyền, dự án, Crew B, phiên bản, phân công đầu tiên kể cả khi đã kết thúc do từ chối, trạng thái, lịch sử nhận việc và số lần đổi. Trong cùng giao dịch, kết thúc phân công A nếu còn hiệu lực, tạo phân công B, đưa nhiệm vụ về `NewAssigned` và ghi nhận PM thực hiện, thời điểm cùng lượt đổi 1/1. Nếu lỗi giữa chừng thì không đổi ai và không tiêu lượt. Không thay người riêng một dòng trong gói. Không cho B → C hoặc B → A trên cùng nhiệm vụ, kể cả qua màn hình khác, thao tác bổ sung hay gửi lại.
3. **BE xác nhận quyền.** Chuyển có hiệu lực khi BE ghi thành công. Kể từ đó A không thể nhận, bắt đầu hoặc gửi kết quả. Nếu A đã nhận thành công trước, PM không được đổi dù Web chưa tải lại. Nếu A vừa từ chối, PM tải lại trạng thái và vẫn còn một lượt. Hai lệnh cùng phiên bản không được cùng ghi thành công.
4. **B nhận toàn gói.** B thấy “Chờ nhận nhiệm vụ” và chỉ có “Nhận nhiệm vụ”. B tự nhận, tải tuyến, chính sách áp dụng và ảnh tham chiếu của PM, rồi lập hồ sơ mới cho toàn bộ nhiệm vụ. Không chuyển nháp hay bằng chứng A sang B. Không thêm xác nhận liên hệ hoặc xác nhận bàn giao trên máy Crew.
5. **Chặn nguồn cũ trên mọi đường nộp.** Áp dụng cho ảnh, GPS, số đo, phát hiện mới, bổ sung, hoàn thành NORMAL, Fast Track, tệp đã tải lên nhưng chưa gắn hồ sơ, gói nhập hộ, gửi trễ và tác vụ xử lý nền. Đối chiếu người tạo ban đầu và mã phân công với phân công đang hiệu lực tại thời điểm ghi nghiệp vụ. Chặn cả dữ liệu của ứng dụng cũ tự nhận việc cục bộ. Không cho gửi vào hàng chờ PM duyệt ngoại lệ, không cập nhật Case, báo cáo Reporter, heatmap, tổng m³ hoặc trạng thái lỗi. Có thể ghi nhật ký mã từ chối, không dùng nội dung A làm chứng cứ của B.
6. **Thông báo rõ ràng.** PM thấy “Đã chuyển cho Crew B · Đã dùng 1/1 lượt”. A thấy “Nhiệm vụ đã chuyển cho người khác. Dữ liệu chưa gửi của bạn không được tiếp nhận.” B thấy “Bạn vừa được giao nhiệm vụ. Hãy nhận việc và lập hồ sơ cho toàn bộ gói.” Không lặp vô hạn thao tác đã bị từ chối. Cập nhật thành công trên máy chủ vẫn có hiệu lực nếu thông báo đến chậm.

#### Bảng quyền theo trạng thái · TARGET_CONFIRMED

| Trạng thái hoặc tình huống | Quyền và kết quả |
|---|---|
| Chờ A nhận lần đầu, 0/1 | A nhận hoặc từ chối. PM có thể chuyển cho B ngay bằng một popup. Hủy không mất lượt |
| A đã từ chối lần đầu, 0/1 | PM vẫn dùng cùng popup để chuyển cho B. B nhận toàn gói trên cùng mã nhiệm vụ. Không đòi phân công A còn hiệu lực, không tạo nhiệm vụ mới |
| Chờ B nhận, 1/1 | Chỉ B được nhận. Chặn từ chối, đổi sang C và đổi về A cả trên giao diện lẫn API |
| A hoặc B đã nhận, đang làm, offline, chờ gửi, đã nộp, đang duyệt, đang xác minh lại, đã hoàn tất hoặc đã hủy | Không chuyển. Việc mở vòng làm lại không khôi phục lượt. Không cấp lượt theo từng dòng hay từng lần gửi |

**Nhận việc · TARGET_CONFIRMED** · Crew A hoặc B chỉ được nhận khi có mạng, áp dụng cho mọi nhiệm vụ Crew, gồm khảo sát, đo, xác minh và sửa chữa. Với NORMAL, dùng một thao tác cho mọi lỗi trong cùng gói. Không nhận riêng từng lỗi, không xếp lệnh nhận vào hàng đợi offline. Nếu mất mạng trước khi nhận, hiển thị “Cần kết nối mạng để nhận nhiệm vụ”. Chỉ mở thực hiện khi BE đã ghi nhận đúng người, đúng phiên bản và máy có dữ liệu công việc cần thiết. Sau đó làm việc, chụp và lưu tại chỗ khi offline. Việc tải lại không tạo phân công mới.

**Cách xử lý mất phản hồi · PROPOSED** · Nếu BE ghi thành công nhưng điện thoại chưa thấy kết quả, máy hiển thị “Đang kiểm tra kết quả nhận gói”, đọc lại khi có mạng rồi tải nốt phần thiếu. PM đã bị khóa đổi ngay từ lúc BE ghi nhận. Không cho một lệnh nhận cũ trong gói ký, nhập hộ hoặc đồng bộ muộn cấp quyền cho gói mới. Crew đã nhận việc được sửa nhanh offline trong thời hạn nhiệm vụ nếu chính sách và bảo hành còn hiệu lực.

**Đếm lượt chuyển · TARGET_CONFIRMED** · Đọc lịch sử của cùng nhiệm vụ hoặc gói qua mọi lần phân công. Lần giao đầu và lần A từ chối đều không tăng số lượt. Sau từ chối, ngay cả khi không còn phân công hiệu lực, chuyển sang B là lần thay thế 1/1. Ghi nguyên tử việc đổi người và tăng lượt. Không tính theo số lỗi, số bản ghi gửi lại hoặc số phân công đang hoạt động. Không đặt lại bộ đếm khi bổ sung bằng chứng.

<a id="review-gate"></a>
#### PM được duyệt lúc nào?

| Loại kết quả | Khi đã đồng bộ đủ một dòng | Khi chưa đủ hoặc bị trả |
|---|---|---|
| Khảo sát hoặc xác minh | PM duyệt ngay dòng đó dù chuyến đang mở. Đưa kết quả về đúng điểm của Case nếu có liên kết | Nếu ảnh đã chốt chưa rõ, PM lập yêu cầu xác minh mới. Chuyến 0 lỗi có thể kết thúc, không tự kết luận Case chưa xác minh |
| Fast Track, kể cả lỗi mới phát hiện lúc làm NORMAL | PM duyệt ngay từng dòng đã có số đo, phiên bản và bằng chứng bắt buộc. Supervisor chỉ xem | Không bổ sung ảnh đã chốt. Ảnh mờ thì xác minh lại. PM yêu cầu thi công lại thì đưa cùng lỗi sang NORMAL. Không sửa lại theo Fast Track |
| Thi công NORMAL | PM chỉ xem tiến độ đến khi Crew hoàn thành và nộp đủ toàn gói. Khi đó mở duyệt từng lỗi | Thiếu một dòng, ảnh bắt buộc bị chặn do vị trí hoặc còn tệp đang xác minh thì khóa duyệt tất cả. Sau hậu kiểm, chỉ yêu cầu xử lý lại lỗi chưa đạt. Không trả cả kế hoạch đã duyệt |

**Cách kiểm tra đề xuất** · Phân biệt “Crew nộp đủ gói” với “PM đã chấp nhận kết quả”. BE đối chiếu danh sách lỗi NORMAL của bản được duyệt, đủ kết quả từng dòng, đủ bằng chứng đã xác minh, biên nhận nghiệp vụ và lệnh kết thúc gói đúng phiên bản. Không chờ PM duyệt để mở quyền PM duyệt. Màn hình có thể gộp lệnh kết thúc vào lần nộp cuối. Nếu phải làm lại, giữ dòng đạt và kiểm đủ vòng mới trước khi duyệt. Lỗi mới Fast Track phát sinh ngoài danh sách không tự sửa danh sách NORMAL.

**Ví dụ** · Gói NORMAL có D1–D3. Khi D1 và D2 đã gửi, PM thấy 2/3 và chưa thể duyệt. Crew gặp D4 trong tuyến, xử lý Fast Track và đồng bộ đủ. PM duyệt D4 ngay. D3 còn tệp xác minh thì gói vẫn chờ. Khi BE xác nhận cả gói, PM duyệt D1, D2 và yêu cầu làm lại D3. Người thực hiện giữ nguyên. Nếu Supervisor trả D3 ở giai đoạn kế hoạch trước thi công, toàn bản D1–D3 phải trình lại.

#### Đối chiếu BE tại `origin/develop` · `355e70da`

**CURRENT_VERIFIED · Hành vi cũ cần đối chiếu.** Các nguồn sau mô tả phiên bản trước thay đổi. Điều kiện đích ở bảng quyền phía trên được ưu tiên.

- [Trạng thái nhiệm vụ, dòng 215–220](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Inspections/FieldInspectionTask.cs#L215-L220) đưa nhiệm vụ hợp lệ về `NewAssigned`. [Nghiệp vụ đo, dòng 77–105](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L77-L105) kết thúc phân công cũ và tạo phân công mới. Khi đo trực tiếp đã `Submitted` phải qua PM xem trước. Đã hoàn tất hoặc đã hủy thì không chuyển.
- [Ca đo đã chạy với hai Crew](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.IntegrationTests/Inspections/H3FieldInspectionWorkflowSqlTests.cs#L842-L865) cho thấy A đọc chi tiết nhận HTTP 403 với `field_assignment_reassigned` và gửi lại cũng bị từ chối. B nhận việc, bắt đầu tiếp và gửi hồ sơ mới bằng phân công của B. Mã bắt đầu cũ có thể được giữ lại. FE phải dùng mã phân công hiện hành để phân biệt quyền của hai người, kể cả khi mã nhiệm vụ và mã bắt đầu không đổi.
- [Điều kiện riêng cho sửa chữa, dòng 36–38](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L36-L38) trả `repair_binding_required` nếu dùng thao tác đổi của nhiệm vụ đo cho `NORMAL` hoặc `CONDITIONAL_FT`. Vì vậy hình FE chưa chứng minh có thể chuyển trọn gói sửa bằng cùng thao tác.
- [Kiểm tra nguồn khi SYNC hoặc HANDOVER](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/OfflineAdmissionValidator.cs#L167-L184) đối chiếu người tạo gốc và phân công còn hiệu lực trước khi xét quyền nhập hộ. [Cấp quyền chuyển gói](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/OfflineWorkflowRepository.Transfer.cs#L227-L264) thuộc Supervisor. Đừng mô tả B mặc nhiên được nhập gói chỉ vì PM vừa giao lại việc.
- [Fast Track offline](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/OfflineWorkflowRepository.FastTrack.cs#L110-L119) có kiểm tra phân công. [Ca kiểm thử phân công hết hiệu lực](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.IntegrationTests/Offline/ND01OriginalWindowSqlTests.cs#L123-L135) thể hiện gói có thể trả HTTP 200 nhưng từng mục có `stale_snapshot` và `durableAcknowledgment=false`. Mobile phải đọc kết quả từng mục, không đánh dấu cả gói đã nộp chỉ dựa vào HTTP 200.
- **Khoảng trống cần cập nhật** · Chưa thấy áp dụng giới hạn đổi một lần trong [luồng đổi trực tiếp](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L77-L105) và [luồng xử lý tác động cũng có REASSIGN](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Handover.cs#L46-L65). Dùng chung điều kiện ở cả hai đường và chuyển gói. Chưa có căn cứ khẳng định mọi đường nộp muộn, nhập hộ hay worker đều từ chối nguồn cũ theo yêu cầu mới. Cần chặn cả khi đã nhận mà chưa bắt đầu. [Lệnh từ chối hiện kết thúc phân công](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L66-L78), do đó phải đọc lần giao đầu từ lịch sử khi PM chọn B. Không cho đường assign coi đây là lần giao đầu miễn lượt.
- **Đề xuất tương thích với BE** · Luồng đo hiện yêu cầu trường `Reason` khi chuyển. Để giữ đúng một popup, ứng dụng có thể tự điền “PM xác nhận đã liên hệ Crew cũ và chuyển nhiệm vụ cho Crew mới” khi PM bấm xác nhận. Không thêm trường nhập cho PM, không tạo trạng thái liên hệ hay API xác minh cuộc gọi.

**Kiểm thử BE chọn lọc ngày 13/12/2026** · 17/17 lượt đạt trên bản trích từ `355e70da`, gồm 1 lượt API và 16 lượt tích hợp SQL Server tạm. Đã kiểm tra đổi người khi đang đo, phiên bản, thời hạn, nguồn đã bị thu hồi và [chặn dùng đường đo để thay đổi phân công sửa chữa](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.IntegrationTests/Repairs/H4RepairExecutionSqlTests.cs#L108-L126). [Ca nhập gói hợp lệ](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.IntegrationTests/Offline/H5OfflineRepairSqlTests.cs#L182-L213) dùng PM làm người nhận. Ca này không chứng minh B có thể dùng gói A sau khi đổi. Chưa chạy UAT Mobile, tình huống nhập hộ sau đổi trên hai máy thật hoặc các ca đề xuất mới ở RP5. Không cộng 17 lượt này vào số liệu CI của các báo cáo. **HISTORICAL** · Ca cũ cho đổi lúc đang đo phải đổi kỳ vọng thành từ chối. Viết ca riêng cho chuyển trước nhận và sau lần từ chối đầu. 17/17 không xác nhận quy tắc mới.

<a id="gps"></a>
## 2. GPS · Quy tắc chung cho Reporter và Crew

**Giữ đúng mốc 60 m.** Trong tài liệu cần ghi rõ đại lượng nào đang so. Trên Android, [Location.getAccuracy()](https://developer.android.com/reference/android/location/Location#getAccuracy()) là bán kính sai số ngang **ước tính** ở mức tin cậy 68%. Vì vậy 60 m là ngưỡng nhận dữ liệu do dự án đặt ra. Không cam kết vị trí thật luôn nằm trong vòng đó.

**Phạm vi bảo hành của Crew · TARGET_CONFIRMED** · Khảo sát toàn tuyến được giao. Một phát hiện mới chỉ thuộc phạm vi khi nằm **giữa hai mặt cắt đầu và cuối tuyến**, kể cả đúng biên, và cách tim tuyến không quá **60 m**. Áp dụng lúc khảo sát, đo và thi công, kể cả offline. Ở ngoài thì bỏ qua, không tạo dòng, không đưa vào kho, không sửa Fast Track, không đưa lên bản đồ mật độ hay gửi PM. Không dùng bề rộng đoạn hay vòng quanh lỗi cũ để mở rộng tuyến.

| Đại lượng | Quy tắc viết vào RP3 | Cách thể hiện ở Web và Mobile |
|---|---|---|
| `accuracyM` của lần lấy tọa độ điện thoại | Có tọa độ hợp lệ, có giá trị sai số hợp lệ và ≤60 m mới cho dùng làm mốc. Thiếu, dữ liệu cũ hoặc >60 m thì lấy lại. Không coi số đo kém là lỗi mới | Cho chụp và lưu nháp tại chỗ. Hiện “Độ chính xác hiện tại ±74 m. Hãy lấy lại vị trí để đạt tối đa 60 m.” Không buộc người dùng di chuyển khỏi lỗi |
| Khoảng cách **phát hiện mới của Crew** đến tim tuyến | Sau kiểm chất lượng, xét giới hạn hai đầu và khoảng cách ≤60 m. Nếu chưa đủ dữ liệu để phân biệt, lấy lại vị trí hoặc tải lại đúng bản tuyến | Cho thấy hành lang và hai đầu tuyến trên bản đồ. Ngoài tuyến chỉ thông báo “Ngoài tuyến bảo hành được giao”. Không tạo lỗi, không mở sửa |
| `distanceToDefectM` từ quan sát mới đến gốc A | Chỉ so với phát hiện trong tuyến và khi có hai điểm đủ điều kiện. ≤60 m có thể ghi cho A nếu đúng đối tượng. >60 m sau khi lấy lại, ghi nhận hiện trạng mới thành B riêng theo ý 15 | Hiện vòng 60 m, điểm hiện tại, ảnh A và số mét. Trong vòng vẫn được chọn “Báo lỗi mới” nếu là hai vết khác nhau |
| Ảnh sau NORMAL so với mốc A | Mobile đo từ vị trí chụp tới đúng mốc A. ≤60 m nộp bình thường, trên 60 m đến 120 m nộp kèm cảnh báo, trên 120 m chỉ giữ nháp. Xem [bảng xử lý](#gps-proof) | PM chỉ nhận ảnh đủ điều kiện. Ảnh luôn thuộc đúng lỗi và lần thi công. Không tự tạo lỗi khác |
| Reporter đến tim tuyến · TARGET_CONFIRMED | Supervisor chỉ chuyển về dự án khi điểm đủ chất lượng, cách tim tuyến ≤60 m và nằm trong hai đầu tuyến. Dùng tim tuyến hiện hành, không cộng sai số vào giới hạn | Ngoài phạm vi thì báo nguyên nhân, chọn dự án khác hoặc yêu cầu bổ sung trên cùng mã. Không đưa vào kho PM. Nếu nhiều tuyến phù hợp, Supervisor chọn đúng dự án |
| Khoảng cách giữa hai nguồn Reporter | Giữ BR-09 hiện có, mặc định 100 m để gợi ý trong cùng dự án. Không dùng làm mốc sai số, điều kiện gộp hay điều kiện nộp ảnh | PM xem gợi ý rồi đối chiếu ảnh và vị trí. Không tự chuyển trạng thái |
| GPS video Drone | Giữ BR-12 và FR-15 về tính liên tục theo thời gian của từng clip. Kiểm tra riêng phần đường được bao phủ. Không dùng quy tắc sai số điện thoại cho video | Hiển thị từng clip, từng chặng và phần đường còn thiếu |

**Điều phối Reporter · TARGET_CONFIRMED** · Bỏ ngưỡng điều phối cũ 200 m. Supervisor chỉ chuyển khi vị trí cách tim tuyến tối đa 60 m và nằm trong hai mặt cắt đầu cuối, kể cả đúng biên. Ví dụ R17 cách tim 145 m bị chặn trước khi chuyển tới PM. Supervisor có thể chọn dự án phù hợp hoặc gửi “Vị trí bạn gửi nằm ngoài phạm vi tuyến bảo hành đã chọn. Vui lòng chụp lại tại vị trí hư hỏng và cập nhật vị trí trên báo cáo này. Cảm ơn bạn.” Giữ nguyên mã R17, lưu lịch sử và kiểm tra lại khi bổ sung. Không gán tọa độ về tim tuyến cho vừa ngưỡng. Với hồ sơ đã chuyển trước ngày áp dụng, đề xuất giữ nguyên lịch sử và chỉ kiểm lại khi điều phối mới hoặc đổi dự án.

<a id="gps-proof"></a>
### 2.1. Ảnh hoàn công NORMAL · xử lý ngay tại vị trí lỗi

**Quy tắc đã chốt** · Mobile đo khoảng cách trước khi cho nộp. Luôn cho chụp và lưu nháp. Dùng vị trí ghi nhận lúc chụp của từng ảnh hoàn công và mốc của đúng lỗi trong gói đã nhận. Kiểm tra được cả khi offline. Vị trí điện thoại lúc đồng bộ không làm ảnh đang bị chặn thành hợp lệ hoặc khiến ảnh đã đạt bị loại.

**Phạm vi đã chốt · TARGET_CONFIRMED** · Ảnh hoàn công NORMAL phải cách lỗi gốc tối đa 120 m mới được nộp. Mốc 60 m từ tim tuyến dùng cho điều phối Reporter và ghi nhận phát hiện mới của Crew. Kiểm chất lượng điểm trước, rồi so khoảng cách chưa làm tròn. Các mã dưới đây là tên đề xuất cho RP4.

| Khoảng cách đến lỗi gốc | Crew trên Mobile | PM trên Web |
|---|---|---|
| ≤60 m · `GPS_MATCH` | Chụp, xem lại và nộp bình thường | Hiện số mét và ảnh đối chiếu. PM vẫn kiểm chất lượng |
| >60 m đến hết 120 m · `GPS_WARNING` | Cho nộp kèm cảnh báo. Hiện số mét, ảnh gốc và nút xem lại. Có thể bổ sung lý do | Hiện “Cần đối chiếu”, số mét và ảnh trước/sau. Chỉ duyệt từng lỗi khi đã nhận đủ cả gói |
| >120 m · `GPS_OUT_OF_RANGE` | Khóa **Nộp ảnh**, giữ ảnh trong nháp. Không xếp vào hàng chờ gửi. Cho xem lại đúng lỗi, lấy GPS mới tại chỗ và chụp bổ sung | Không có ảnh này trong hồ sơ duyệt. Dòng còn thiếu bằng chứng bắt buộc thì gói chưa đủ. Không có ngoại lệ bằng giải trình |
| Thiếu mốc, thiếu tọa độ, vị trí cũ hoặc sai số không đạt · `NOT_COMPARABLE` | Lưu ảnh và nháp, không tự gán 0 m. Nếu thiếu điểm chụp hợp lệ, lấy lại tại chỗ và chụp bổ sung. Không gắn GPS của lần sau lên ảnh cũ | Nêu rõ thiếu gì. Nếu thiếu mốc gốc do dữ liệu dự án, PM xử lý dữ liệu gốc. Không bắt Crew chụp lại vô ích |

**Vì sao có thể lệch 80 m** · Nếu hai lần đo lệch 40 m theo hai hướng ngược nhau, cùng một vết hỏng có thể cho hai điểm cách nhau 80 m. Đây là lý do cần kiểm ảnh. Với ảnh NORMAL, 80 m nằm trong vùng được nộp kèm cảnh báo. Trên 120 m thì Mobile chặn nộp. Chỉ số sai số do điện thoại báo là ước lượng, không bảo đảm sai số thật nằm trong giới hạn đó. Không cộng hai chỉ số sai số để tự cho đạt, không lấy 120 m làm phạm vi tuyến.

**Bốn việc cần triển khai cùng nhau · PROPOSED**

1. **Chọn đúng lỗi.** Từ chi tiết D1 mở camera theo mã dự án, gói, phân công, lỗi, lần thi công và mục đích ảnh. Gắn ảnh trước và sau bằng cùng mã lỗi và lần thi công. Chụp D1 xong không được tự gán sang D2 gần hơn. Lỗi mới có thao tác riêng. Fast Track giữ GPS ảnh trước, ảnh sau vẫn bắt buộc nhưng không cần GPS.
2. **Giúp Crew đối chiếu.** Trước khi chụp hiện ảnh gốc, sơ đồ tuyến, tâm lỗi, vòng 60 m và vị trí máy. Khi chụp giữ ảnh tham chiếu thu nhỏ. Gợi ý ảnh cận và toàn cảnh có vật mốc khi vị trí lệch. Không tự tăng số ảnh bắt buộc. Không yêu cầu Crew rời vết hỏng để tìm điểm GPS đẹp.
3. **Lấy điểm mới.** [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/#locationgetcurrentpositionasyncoptions) phân biệt vị trí hiện tại với vị trí đã lưu có thể cũ. Bắt đầu lấy mẫu lúc mở camera. Thử ưu tiên sai số ≤20 m trong khoảng 5–8 giây, kiểm chứng trên thiết bị trước khi chọn thời gian chờ chính thức. Quá thời gian vẫn cho chụp. Không dùng điểm của ảnh trước, của lỗi khác hay vị trí lúc đồng bộ. Không có tọa độ đạt thì giữ nháp và nêu cách bổ sung.
4. **Kiểm lại trên BE.** Lưu mốc lỗi theo phân công, tọa độ ảnh, sai số, nguồn, thời điểm lấy điểm và chụp, mã ảnh và phiên bản quy tắc. BE tính lại từ dữ liệu gốc trên cả luồng trực tiếp và đồng bộ. Nếu ứng dụng cũ gửi ảnh ngoài vùng, từ chối ảnh đó, trả mã ảnh cùng lý do, không ghi biên nhận thành công cho ảnh và không tự thử lại vô hạn. Giữ các kết quả hợp lệ đã nhận. Mức cảnh báo không phải quyết định nghiệm thu.

**Ví dụ gói ba lỗi** · D1 và D2 đã gửi. D3 có ảnh cách mốc gốc 125 m. Mobile báo “Ảnh cách lỗi D3 125 m, vượt giới hạn 120 m. Ảnh đã lưu nháp. Hãy kiểm tra đúng lỗi, lấy lại vị trí tại chỗ và chụp lại trước khi chốt.” D3 mới có hai ảnh sau hợp lệ. Ảnh thứ ba 125 m chỉ ở nháp nên PM vẫn thấy 2/3 lỗi. Trước khi chốt, Crew chụp lại ảnh thứ ba cách 80 m, đủ chất lượng và được BE tiếp nhận thì D3 có cảnh báo. Khi Crew nộp đủ gói, PM mới duyệt được từng lỗi. Nháp 125 m không được tự gửi kèm và không buộc Crew xóa để nộp ảnh hợp lệ.

**Đối chiếu BE** · [FieldLocationComparison.cs](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldLocationComparison.cs#L15-L65) dùng ngưỡng 100 m và chọn điểm xa nhất. [Intake.cs](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Intake.cs#L119-L167) kiểm liên hệ với lần thi công, thời điểm và tệp đã xác minh. Tận dụng kiểm tra này, tách phân mức hoàn công NORMAL khỏi đo khảo sát, GPS video và gợi ý trùng Reporter. Không thay mọi hằng số 100 m trong dự án.

### 2.2. Ví dụ đối chiếu

1. Reporter chụp tại đường, sai số 60 m và cách tim tuyến đúng 60 m trong hai đầu tuyến → đạt cả hai kiểm tra vị trí. Sai số 61 m dù sát tim tuyến → lấy lại vị trí trước khi dùng. Hồ sơ cũ thiếu GPS vẫn giữ để bổ sung.
2. Reporter có điểm tốt nhưng cách tim tuyến 85 m → “Vị trí cách tim tuyến dự án này 85 m, vượt giới hạn 60 m. Hãy chọn dự án khác hoặc yêu cầu bổ sung.” Nếu thiếu hình học tuyến, báo cho bên quản lý dự án sửa dữ liệu, tránh yêu cầu Reporter chụp lại vô ích.
3. Crew cách A 80 m, sai số máy 40 m → cho chụp, kiểm tra lại tại chỗ. Nếu đang ghi nhận một hư hỏng ở điểm mới trong tuyến và vẫn >60 m thì lập B, không ghi đè A. Nếu là ảnh hoàn công NORMAL của A thì giữ A và cảnh báo 80 m, không tự tạo B. Ảnh đúng 120 m vẫn được nộp kèm cảnh báo. Ảnh 120,01 m chỉ lưu nháp.
4. Fast Track với A giữ ảnh và mốc gốc PM đã cung cấp, lưu quan sát trước sửa để đối chiếu. Với B chưa có mốc, GPS ảnh trước đủ điều kiện làm gốc. Cả hai bắt buộc ảnh sau ở màn xác nhận, **không yêu cầu GPS ảnh sau Fast Track**. Một lỗi chỉ có một mốc gốc, nhiều ảnh là chứng cứ.
5. Crew cách tim tuyến đúng 60 m và nằm giữa hai đầu → thuộc phạm vi. Cách 60,01 m hoặc vượt quá cuối tuyến 1 m dù đứng trên đường kéo dài → ngoài phạm vi. Nếu cách gốc A 80 m nhưng cách tim tuyến 8 m và vẫn trong tuyến, đây có thể là B riêng. Không áp kiểm tra tạo B lên ảnh hoàn công của A.

<a id="r12"></a>
## 3. RP1 v1.3 và RP2 v1.2 · Chốt phạm vi trước khi viết yêu cầu

### 3.1. RP1 — Project Introduction

| Vị trí trong bản gốc | Thao tác cụ thể |
|---|---|
| Mục 3, Table 4 và Figure 1 | Giữ vấn đề và nguồn đã đăng ký. Nêu tình huống một tuyến dài cần nhiều lần bay, phản ánh từ nhiều nguồn và Crew mất kết nối như nhu cầu vận hành mới. Context chỉ có một hệ thống, ngoài biên là các vai trò và dịch vụ có thật. Bổ sung luồng danh từ “routing feedback”, “measurement records”, “policy and field instructions”, “per-defect review results”, “NORMAL plan and Fast Track summary”. Không đưa kho việc hay CSDL vào giữa sơ đồ |
| Mục 4, Table 5 | Tách mục tiêu đối soát nhiều nguồn khỏi việc xác nhận lỗi thật. Mô tả PM quản lý theo tuyến, Crew xử lý ở hiện trường, Supervisor chỉ duyệt NORMAL. Tránh hứa AI tự xác định kích thước hoặc tự duyệt lỗi |
| Mục 5.1, Table 6 | WF-01 thêm phân chặng theo lý trình. WF-02 đang chỉ có Reporter và PM, thêm Supervisor. WF-03 giữ kiểm GPS từng clip và bổ sung độ phủ tuyến. WF-04 giữ chuỗi NORMAL, thêm nhánh khảo sát, Fast Track và xử lý sau đo. Tách dòng Extension hiện gộp nhiều tính năng thành các khả năng có thể kiểm chứng. WF-04 ghi một chuyến khảo sát đang giao trên mỗi tuyến, một Crew cho cả gói sửa, xét Fast Track từng lỗi và PM xem tổng sau đồng bộ. |
| 5.2–5.3 | Ghi mất mạng vẫn lưu được hồ sơ, chống gửi trùng, giới hạn vị trí theo mục 2. Phân biệt phần mở rộng chọn thực hiện với phần chưa cam kết. Không đưa đo kích thước bằng AI trở lại phạm vi |
| Mục 6, Table 7 | Giữ OBJ-01…04. Bổ sung bằng chứng lần lượt là một việc có bốn chặng, truy vết báo cáo và bổ sung, clip đủ điều kiện đến quyết định PM, một đợt NORMAL đi hết vòng. Thêm tiêu chí mở rộng độc lập cho hoàn tất Fast Track offline và chuyến 0 lỗi. Không dùng Fast Track thay bằng chứng OBJ-04 |
| Mục 7–8, Tables 8–9 | Bổ sung bộ dữ liệu demo, phiên bản chính sách, nhật ký đo và biên nhận đồng bộ. WP1 đặc tả và kiểm tra, WP2 video và AI, WP3 GIS và nghiệp vụ, WP4 Web, WP5 Mobile và thử hiện trường. Không tự đổi chủ nhiệm |
| Mục 9–10, Table 10 | Nêu cách dùng khoảng cách điểm đến đường và kiểm tra biên. Giữ hai khác biệt cũ về AI và callback. Thêm các dòng “Registered scope / Proposed clarification / Impact / Confirmation” cho chuyến độc lập, Fast Track offline kể cả B mới, duyệt NORMAL theo đợt, bốn chặng và quy tắc GPS. Đánh dấu chờ xác nhận học phần nếu thay đổi tiêu chí nghiệm thu |

**Câu gợi ý cho 5.1**  
> The registered MVP retains the complete NORMAL repair workflow. The proposed release also covers independent field surveys, multi-leg drone assignments and policy-based offline Fast Track. The PM reviews completed Fast Track work. The Supervisor approves the NORMAL plan as a whole and can inspect Fast Track results without approving them.

### 3.2. RP2 — Project Management Plan

- [ ] **Mục 1–3, Tables 2–4 và Figure 1.** Thêm tiêu chí không mất hồ sơ khi gửi lại, không giao trước khi duyệt đủ đợt, không lẫn A/B. Bóc tách khối lượng bổ sung theo WP1–5. Giữ số ước tính và Gantt đã ghi nhận. Gắn phần chưa thực hiện vào kế hoạch mới, không tự điền ngày commit, người thực hiện hay số giờ.
- [ ] **Mục 4–5, Tables 5–6.** Giao trách nhiệm kiểm thử đối chiếu Mobile và BE cho cùng bộ số đo, Web cho ma trận quyền, QA cho ca giao đồng thời và gửi lại. Chuẩn bị tuyến 10 km có đoạn cắt qua km 3, bốn clip có dấu thời gian, hai tài khoản Reporter, một chuyến trống, hai tài khoản Crew trên hai máy và hai phiên PM để thử giao trùng và một chính sách kiểm thử có phiên bản.
- [ ] **Mục 6, Table 7.** Mở rộng R-04 cho clip đúng GPS nhưng thiếu phần đường. R-05 thêm xung đột giữa lệnh nhận và đổi người, dùng nhầm hồ sơ cũ của A hoặc cộng trùng khối lượng khi B nhận toàn gói, đồng bộ trùng và áp nhầm phiên bản tại lúc nhận. R-06 thêm khôi phục dữ liệu cũ thiếu sai số GPS. Đề xuất R-08 “giao trùng tuyến, chia nhỏ gói cho nhiều Crew hoặc cộng trùng khối lượng”, R-09 “trả một dòng nhưng giao được dòng khác”, R-10 “kết thúc chuyến nhưng không cập nhật hồ sơ nguồn”. Mỗi dòng ghi người theo dõi theo vai trò, dấu hiệu, cách xử lý và ca kiểm tra tương ứng ở mục 6.
- [ ] **Mục 7–9 và Table 8.** Đặt thứ tự duyệt đặc tả → duyệt thiết kế → viết test dự kiến → mới sửa BE → kiểm Mobile/Web → thu bằng chứng. Ghi đúng phạm vi AI hỗ trợ rà tài liệu, người xác nhận và tình trạng thực tế. Tách mốc tài liệu, SHA nguồn và biên nhận môi trường.
- [ ] **Mục 10–11, Tables 9–10.** Lập danh sách bản Word/PDF, Draw.io, Excel, Figma, kịch bản demo và bằng chứng. Lưu đúng bản liền trước làm backup khi phát hành. Chỉ ghi PR, người duyệt hoặc link có quyền xem sau khi kiểm tra.

<a id="r3"></a>
## 4. RP3 v1.13 — Software Requirement Specification

### 4.1. Những chỗ phải sửa đồng thời

- [ ] **Mục 1, Table 2, mục 5 đoạn cuối và mục 8 Table 35, CON-05.** Hiện phần giới thiệu, giao diện và ràng buộc tách FastTrack/offline khỏi core. Giữ lịch sử MVP, thêm phạm vi bản đề xuất ở cả ba chỗ. Định nghĩa phân biệt `Report`, `Case`, `AI finding`, `field observation`, `defect`, chuyến đo, chặng bay, lần sửa, đợt NORMAL, phiên bản chính sách và biên nhận đồng bộ.
- [ ] **Mục 2 Table 3 và mục 4.3 Table 26.** Supervisor được yêu cầu Reporter bổ sung ngay trước điều phối. Ô Supervisor ở dòng “Owned Report supplement” đang để trống quyền. PM được tạo, duyệt và phát hành chính sách, quản lý kho tuyến, giao đo, hậu kiểm Fast Track và trình NORMAL. Crew được phát hiện lỗi khi khảo sát, đo hoặc sửa. Operator chỉ nộp chặng được giao. Reporter chỉ đọc nội dung công bố của mình. Crew đầu có quyền nhận hoặc từ chối. Crew thay thế chỉ nhận. Chỉ PM được chuyển trước khi nhận hoặc sau từ chối lần đầu. PM duyệt theo bảng ở [mục 1.3](#review-gate). Danh mục sáu nhãn cố định. Bỏ quyền thêm, sửa, xóa, bật hoặc tắt loại lỗi của Supervisor ở Web và BE.
- [ ] **Mục 4.1 Table 5.** Giữ WF-01…04 để các file khác không mất tham chiếu. Dùng các nhánh mô tả WF-04A khảo sát và đo, WF-04B Fast Track, WF-04C NORMAL. Nếu dùng các mã này trong Excel, giữ cột workflow cha là WF-04 để công thức thống kê không bỏ sót.
- [ ] **Mục 4.2 Tables 6–24f.** Sửa cả danh mục và từng đặc tả. Với mỗi UC ghi actor, điều kiện trước, trigger, bước chính, ngoại lệ, đầu ra và dữ liệu được giữ khi lỗi. Bổ sung quan hệ trong Table 24a nếu vẽ trên hình.

**Câu thay CON-05 đề nghị**  
> The original core acceptance scope retains the four registered workflows, including end-to-end NORMAL repair. The proposed extension covers independent Crew surveys, multi-leg coverage, offline Fast Track and batch-level NORMAL approval. Each extension requires separate acceptance evidence before it is reported as delivered.

### 4.2. Mục 3 Table 4 · Sửa BR theo nhóm

| BR hiện có | Viết lại hoặc làm rõ |
|---|---|
| BR-01, 02, 07 | Ràng buộc quyền theo vai trò, dự án và lần giao. Ảnh chụp tại máy có thể ở trạng thái chờ gửi. Chỉ dùng làm bằng chứng đã xác minh trên hệ thống sau khi nộp và kiểm thành công |
| BR-03–06 | Tách đoạn đường quản lý bề rộng khỏi chặng bay. Kiểm tra lịch bảo hành, giao lại, tuyến phiên bản nào, Operator và chặng còn thiếu. Không ép bốn clip cho mỗi đoạn |
| BR-08–11, 20, 22 | Đối chiếu vị trí trước điều phối, bổ sung trên báo cáo cũ, giữ nguồn riêng, quyền xem, điều kiện kết luận FIELD/DRONE. BR-09 vẫn chỉ gợi ý 100 m. Đổi nhóm không làm mất lịch sử |
| BR-12–15 | Phân biệt tiếp nhận dataset, tính liên tục GPS, độ phủ mặt đường, AI chạy và PM xác nhận. Khung hình chưa duyệt không tính vào danh sách lỗi hay heatmap |
| BR-16–17, 21 | Tách nhiệm vụ đo có sẵn lỗi khỏi chuyến chủ động. Mỗi dòng có số đo, ảnh, kết quả và lý do riêng. Không yêu cầu chuyến độc lập toàn tuyến phải tạo lỗi để kết thúc. Mỗi tuyến chỉ có một chuyến khảo sát Crew đang được phân công. Chỉ khi Crew A đang chờ nhận hoặc đã từ chối lần đầu, PM chọn Crew mới và xác nhận chuyển ngay trên một popup duy nhất, tối đa một lần mỗi nhiệm vụ. Phải giữ lịch sử và tối đa một phân công hiệu lực. |
| BR-18–19, 23 | NORMAL có phê duyệt cả đợt trước giao và chờ đủ gói trước khi PM duyệt từng lỗi sau sửa. Fast Track chỉ hậu kiểm bởi PM. Giữ lịch sử từng lần và lý do chuyển NORMAL. BR-24 về tài khoản giữ nguyên |

**Các mã BR mới đề xuất** · Thêm dòng có nguồn “Owner clarification, 13 Dec 2026”, điều kiện thực thi và ngoại lệ. Không ghi nguồn là phiếu v1.2 cho các con số mới.

| Mã | Câu quy tắc có thể đưa vào cột Rule |
|---|---|
| BR-25 | A phone capture used as a location reference shall have a valid horizontal accuracy estimate of at most 60 m. An unusable fix shall retain the draft and require a fresh fix. |
| BR-26 | The Supervisor may route a Report only if its qualified location lies between the route endpoints and at most 60 m from the selected road centerline. |
| BR-27 | A distinct in-scope field observation beyond 60 m from the assigned defect shall be recorded separately after a location recheck. Proximity alone shall never merge defects. |
| BR-28 | One survey assignment may contain multiple primary flight legs. Each leg covers at most 3,000 m. Completion requires the union of accepted coverage for all required road intervals and strips. |
| BR-29 | A full-route Crew survey may start without a known defect and may end with zero or more observations. Each observed defect retains one reference point and multiple evidence files. |
| BR-30 | The PM shall publish one project-wide policy covering all six fixed model labels before creating or assigning any Crew task. Each task shall retain the revision in effect at its first assignment, including on reassignment, offline execution and synchronization. Later revisions apply only to new assignments. Supervisors have read-only access to the catalog. |
| BR-31 | The PM shall set maximum length, width, depth and volume for small potholes. All four limits and every mandatory checklist item must pass. Crew shall evaluate eligible assigned and newly observed in-scope defects locally using the downloaded policy. No pre-created repair order or prior per-defect PM approval is required. Fast Track remains available for the task duration while the policy and warranty remain valid. There is no fixed 24-hour execution cap. |
| BR-32 | During measurement or repair, a newly discovered in-scope defect may be repaired immediately only if it meets the applicable Fast Track policy. Otherwise record it for PM review. |
| BR-33 | Fast Track requires a geolocated before photo and an after photo linked to the same defect and execution. The after photo does not require GPS. |
| BR-34 | As soon as an individual result is synchronized and complete, the PM accepts completed Fast Track work or routes the same defect to NORMAL for rework. The Supervisor has read-only access to the Fast Track outcome. |
| BR-35 | Returning any NORMAL proposal item returns the entire revision. No item is dispatchable until the Supervisor approves the complete revision. |
| BR-36 | A Report retains separate published progress for its associated defects. Completion shall not be announced while any applicable defect remains open. |
| BR-37 | The mobile app shall assess each defect independently. The PM shall monitor synchronized quantities without imposing an aggregate eligibility limit. Replaying a submission shall not increase the reported total. |
| BR-38 | The density map shall count distinct confirmed defects within the selected scope and period, independently of source and photo counts. |
| BR-39 | A route may have only one active Crew field task at a time. A dispatched NORMAL package reserves the route until the Supervisor confirms final completion. Only one Crew may perform that survey. No Crew may perform it between initial refusal and replacement. On the same route, survey or measurement work and a NORMAL repair assignment must not overlap in either order. |
| BR-40 | A single Crew shall be responsible for the entire assigned repair package on the road section. All included repairs must be feasible before dispatch. Individual defects shall retain separate progress and evidence. |
| BR-41 | Only the PM may replace the initial Crew, once per task, while the first assignment is awaiting acceptance or after its refusal. Count successful replacements from task history. Initial assignment and refusal do not consume the change. One dialog confirms prior contact and warns about the limit. The entire package moves together. Acceptance permanently disables replacement. |
| BR-42 | The initial Crew may accept or decline. The replacement Crew may only accept. The previous Crew has no further authority. Every Crew task requires online acceptance. A NORMAL package is accepted in full. Offline acceptance and per-defect acceptance are forbidden. Field work can continue offline after confirmed acceptance and download. |
| BR-43 | Reject new evidence from an ended assignment regardless of capture time, uploader, device or transfer grant. A signed transfer preserves the original actor and assignment. |
| BR-44 | The PM may review each complete synchronized survey or Fast Track result immediately. For NORMAL execution, the PM may review individual defects only after the whole package has been completed and submitted by the Crew. |
| BR-45 | Crew shall record new defects only within 60 m of the assigned warranty centerline and between the route start and end cross sections. Out-of-scope discoveries are excluded from reporting, repairs and density counts. |
| BR-46 | For NORMAL completion evidence, Mobile shall check each capture against the selected defect before submission. Allow submission up to 60 m, warn and allow above 60 m through 120 m, and block submission beyond 120 m. Preserve the draft and its original defect and execution. |

### 4.3. Mục 4.2–4.3 · UC, FR và tiêu chí nghiệm thu

| Chỗ sửa | Tiền điều kiện, luồng và kết quả phải đưa vào Tables 25 và 25a |
|---|---|
| UC-01–03, FR-01–05 | Tuyến có lý trình và bề rộng theo đoạn. PM giao một việc, xem các chặng chính. Ví dụ [0,3], [3,6], [6,9], [9,10] km. Một đoạn từ 2,6 đến 3,4 km được tính 400 m ở mỗi chặng. Chạm biên không được cộng hai lần |
| UC-04–07, 21–23, FR-06–12 | Reporter chụp trực tiếp, kiểm chất lượng điểm. Supervisor xem khoảng cách và lý do chặn, chọn dự án khác hoặc yêu cầu bổ sung. PM xem nguồn, giao xác minh, nhận kết quả đúng Case rồi công bố tiến độ riêng. Bổ sung không tạo Report mới |
| UC-08–10, 19–20, FR-13–17 | Operator xem tuyến và trạng thái 4 chặng, gửi lần lượt dù sai thứ tự. Clip 3 lỗi không xóa ba clip tốt. Kiểm tra GPS và phần phủ riêng. PM duyệt khung hình thành lỗi hoặc gắn bằng chứng vào lỗi đã xác nhận. Không đồng nhất chuyến bổ sung với chặng chính số 4 |
| UC-11–13, FR-18–21 | Sau khi kiểm đủ chính sách mọi loại, PM chọn các lỗi trong kho hoặc tạo khảo sát trống nếu tuyến chưa có chuyến Crew đang giao. Crew nhận online, tải quyền và chính sách rồi đo từng lỗi, được thêm B trong phạm vi tuyến. PM duyệt từng kết quả khảo sát đã đồng bộ đủ ngay cả khi chuyến chưa xong. Kiểm đủ ảnh tại chỗ. Sau khi chốt không được nộp thêm ảnh cho dòng cũ. Đồng bộ thất bại phải còn bản nháp |
| UC-14–16, FR-22–26 | Sau đo và hậu kiểm Fast Track, PM chọn lỗi NORMAL, nhập phương án, bằng chứng, khối lượng và checklist. Supervisor xem từng dòng, chốt cả đợt. Chỉ giao đúng bản duyệt, chọn một Crew cho toàn gói. Không chia một gói cho nhiều Crew. Crew xem phương án trước sửa. PM chỉ duyệt từng lỗi khi toàn gói đã hoàn thành và nộp đủ. Hậu kiểm sau thi công chỉ làm lại lỗi không đạt. Mobile chỉ cho nộp ảnh sau NORMAL khi đạt điều kiện BR-46. Phân biệt lưu nháp, chờ gửi và đã được tiếp nhận. |
| UC-17, FR-27 | Xác minh ảnh theo đúng lỗi, lần thực hiện và loại trước/sau. Một tệp lỗi không đánh dấu cả chuyến đã đồng bộ. UC-18 và FR-28 giữ phần khôi phục tài khoản |

**Đề xuất thêm sau UC-23 và FR-28** · Mã mới giữ nguyên số cũ. Chọn mức ưu tiên sau khi chốt phạm vi học phần. Mỗi dòng là gợi ý cho cột Statement và kiểm tra Given–When–Then.

| UC / FR mới | Yêu cầu | Điều kiện nghiệm thu tối thiểu | BR |
|---|---|---|---|
| UC-24 / FR-29 | PM tổ chức kho theo tuyến và giao một chuyến có nhiều điểm | Chọn A, C rồi giao một lần. Đo A không đổi trạng thái C | 01, 16, 29 |
| UC-25 / FR-30 | PM giao khảo sát chủ động | Đủ bộ chính sách mới tạo và giao. Mỗi tuyến chỉ có một chuyến đang giao và một Crew. Khảo sát toàn tuyến. Kết thúc 0 lỗi không sinh lỗi giả. PM duyệt từng dòng đủ ngay sau đồng bộ | 29, 30, 39, 44, 45 |
| UC-26 / FR-31 | Crew báo lỗi phát sinh | Từ màn đo hoặc sửa A đều mở được B trong hành lang 60 m giữa hai đầu tuyến, lưu nhiều ảnh, một mốc, số đo và quay lại A | 25, 27, 29, 32, 45 |
| UC-27 / FR-32 | PM quản lý một chính sách theo dự án | Ổ gà nhỏ có bốn giới hạn và checklist bắt buộc. Hiện sáu dòng cố định và loại còn thiếu. Chặn tạo và giao mọi việc Crew nếu thiếu bản hợp lệ. Khóa tạo, chỉnh và phát hành khi còn task Crew có thể dùng revision hiện hành, kể cả chờ đồng bộ. Sau khi task liên quan đóng, phát hành revision mới cho giao mới và giữ riêng revision đã pin trên task cũ. Supervisor chỉ xem danh mục | 30 |
| UC-28 / FR-33 | Mobile nạp chính sách và tính riêng từng lỗi tại máy | Nhận việc khi có mạng, tắt mạng, đo A hoặc B offline trong thời hạn nhiệm vụ, policy đã pin và bảo hành còn hiệu lực; không áp dụng trần 24 giờ. Kết quả có phiên bản, đơn vị, khối lượng theo đúng đại lượng và lý do. Ổ gà chỉ đạt khi đủ bốn giới hạn và toàn bộ checklist. Không có yêu cầu duyệt trực tuyến | 31, 32, 37 |
| UC-29 / FR-34 | Crew hoàn tất Fast Track | Đủ điều kiện thì chụp trước có GPS, sửa, bấm hoàn thành, thêm ảnh sau và xác nhận. Thiếu ảnh sau không đánh dấu xong | 31–33 |
| UC-30 / FR-35 | Đồng bộ và kiểm tra từng kết quả | Gửi B hai lần do mất phản hồi, PM chỉ thấy một lần sửa và khối lượng của lần đó chỉ được cộng một lần. Lỗi ở B không làm mất A | 07, 23, 37 |
| UC-31 / FR-36 | PM hậu kiểm Fast Track | Duyệt ngay mỗi dòng đồng bộ đủ. Chấp nhận A, chuyển B sang NORMAL khi yêu cầu sửa lại. Supervisor đọc được cả lịch sử nhưng không được quyết định Fast Track | 34, 35, 44 |
| UC-32 / FR-37 | PM xem bản đồ mật độ | Hai Reporter, một AI và nhiều ảnh cùng A thì đếm một. A và B riêng thì đếm hai dù ở gần nhau | 10, 13, 38 |
| UC-06, 07, 22 / FR-38 | Chặn điều phối và nhận bổ sung đúng hồ sơ | Sai dự án bị chặn, bổ sung hợp lệ mở lại kiểm tra, không tự động duyệt | 08, 20, 25, 26 |
| UC-07, 10, 13 / FR-39 | Kết quả FIELD hoặc DRONE trở lại Case | Đúng nguồn và đủ bằng chứng thì PM kết luận được. Sai lần giao hoặc chưa có kết quả thì vẫn chờ | 13, 20, 23 |
| UC-05 / FR-40 | Reporter theo dõi nhiều lỗi trong một Report | Một lỗi đóng trong hai lỗi chỉ hiển thị 1/2. Người khác không xem được báo cáo | 08, 36 |
| UC-14, 15 / FR-41 | Khóa toàn bộ phiên bản NORMAL bị trả | Supervisor trả C, PM không giao được B. Chỉ bản trình lại đầy đủ đã duyệt mới mở giao toàn gói cho một Crew | 18, 35, 40 |
| UC-03, 08, 09 / FR-42 | Xác nhận độ phủ theo khoảng và dải | Bốn clip có chồng lấn nhưng thiếu 100 m không được báo đủ. Bổ sung đúng phần thiếu thì mới hoàn tất | 03, 06, 12, 28 |
| UC-30, 31 / FR-43 | PM xem khối lượng Fast Track sau đồng bộ | Tính theo mã lỗi và lần thực hiện đã tiếp nhận, tách trạng thái chờ PM, đã đạt, chuyển NORMAL. Không dùng số tổng để xét quyền sửa lỗi tiếp theo | 23, 34, 37 |
| UC-11, 25 / FR-44 | Kiểm tra chuyến Crew đang giao theo tuyến | Hai PM đồng thời giao khảo sát trên cùng tuyến thì chỉ một lần thành công. Không giao NORMAL khi đang khảo sát hoặc đo. Không giao khảo sát hoặc đo trước khi Supervisor xác nhận hoàn tất NORMAL cùng tuyến. Cho giao trên tuyến khác nếu đủ bộ chính sách | 16, 30, 39 |
| UC-15 / FR-45 | Giao toàn gói NORMAL cho một Crew | Kiểm đủ bộ chính sách, tuyến trống và khả năng thi công của mọi dòng trước khi giao. Gói gồm A và B chỉ có một Crew phụ trách. Từ chối phân công riêng B cho Crew thứ hai. Tiến độ của A và B vẫn độc lập. PM chờ hoàn thành và nộp đủ gói mới được duyệt từng dòng | 18, 30, 35, 39, 40, 44 |

**Mở rộng UC-11, UC-12 và UC-15** · FR-19, FR-35, FR-44 và FR-45 dùng chung BR-41–43. Khi A còn chờ nhận hoặc đã từ chối lần đầu, PM chọn B và xác nhận chuyển trong một popup có cảnh báo giới hạn một lần. Hủy giữ nguyên tình trạng trước khi mở popup và không mất lượt. Nếu A đã từ chối, việc vẫn chờ PM chọn người. Nếu A chưa từ chối thì A mất quyền ngay khi chuyển thành công. B nhận toàn gói, không có lựa chọn từ chối trên lượt chuyển. Không thêm trạng thái cuộc gọi. Nếu A đã bị thay mà vẫn gửi thì từ chối do mất quyền và không đổi dữ liệu nghiệp vụ. Thao tác nhập hộ giữ mã phân công nguồn. Ghi rõ quyền PM và quyền cấp phép chuyển dữ liệu của Supervisor trong ma trận. Xem [mục 1.3](#handover).

### 4.4. Mục 4.3–4.6 · Kiểm tra dữ liệu và vòng đời

- [ ] **Table 25b.** Giữ VAL-01 về lý do thao tác và VAL-05/06 về quyền, đăng nhập. VAL-02/03 hiện mô tả chiều dài và diện tích. Bổ sung quy tắc thể tích dẫn xuất, đơn vị, số đo thiếu, âm, bằng 0, ngưỡng đúng bằng và lớn hơn. “Chưa biết” không được tính thành 0 để đạt Fast Track. VAL-04 tách thời điểm ảnh cho hồ sơ cũ và ảnh chụp trực tiếp. VAL-07 giữ kiểm tra thời gian offline, bổ sung bản chính sách, hết hạn, gửi lại và chuyển giao trách nhiệm. Thêm kiểm tra phạm vi tuyến cho phát hiện mới. Việc đổi người không có ô nhập lý do. Từ chối chỉ mở ở phân công đầu.
- [ ] **Table 26.** Thêm các dòng “Create and publish policy”, “Record new defect”, “Start local Fast Track”, “Review Fast Track”, “Return NORMAL revision”, “View density map”. Phân biệt xem, thực hiện, duyệt. Supervisor chỉ xem Fast Track và danh mục sáu nhãn. Crew không sửa chính sách hay tự duyệt. PM không tự duyệt kế hoạch NORMAL. Thêm quyền đổi và điều kiện mở duyệt theo BR-41–44. Áp dụng cho cả thao tác đơn lẻ, hàng loạt và đường dẫn trực tiếp.
- [ ] **Tables 27–29a.** Mỗi bảng có sự kiện, điều kiện BR, người thực hiện, kết quả và chuyển bị cấm. Đừng dùng một cột trạng thái để thay cho cả chuyến, lỗi thực tế, lần sửa và đợt. Các tên mới dưới đây là mô tả nghiệp vụ chờ ánh xạ enum.
- [ ] **Table 29.** Cấm kết luận khi thiếu nguồn, đóng A bằng ảnh của B, tự duyệt khung AI, phát hành lệnh NORMAL từ bản bị trả, yêu cầu Supervisor duyệt Fast Track, sửa Fast Track lần hai khi PM đã chuyển NORMAL, đóng báo cáo khi còn lỗi mở và đổi bản chính sách của nhiệm vụ đã giao hoặc cho Supervisor ghi danh mục. Cấm đổi sau nhận, đổi lần hai, B từ chối, duyệt sớm dòng NORMAL và tạo lỗi Crew ngoài tuyến. Cấm đưa ảnh NORMAL ngoài vùng vào hàng gửi hoặc tính ảnh bị chặn là một lần nộp thành công. Cấm tạo hoặc giao việc khi bộ chính sách chưa đủ. Cấm nhả tuyến NORMAL khi Crew nộp đủ hoặc PM vừa duyệt xong.
- [ ] **Tables 30, 30a.** Giữ NS-01…05. Bổ sung kiểm tra độ phủ lũy kế, gửi lại dữ liệu theo từng lỗi, cập nhật tiến độ Reporter đúng một lần và tính mật độ từ mã lỗi thật. Mô tả kết quả khi mất phản hồi hoặc bằng chứng chưa sẵn sàng.
- [ ] **Table 31, AI-01.** Phân biệt khung AI, bằng chứng và lỗi đã duyệt. Không dùng kích thước bounding box tính m³. Giữ nguyên số liệu mô hình cũ nếu không có lần đánh giá mới.

### 4.5. Danh sách hình RP3 theo đúng caption đang có

| Hình | Cách sửa nội dung và đường đi |
|---|---|
| 2, 3a, 3b | Hình 2 thể hiện kho theo tuyến → đo → Fast Track → kế hoạch NORMAL cho phần còn lại. 3a giữ thiết lập và sửa hồ sơ. 3b tách chia chặng khỏi chia đoạn, bỏ access point |
| 4a, 4b, 4b2 | 4a thêm kiểm sai số điện thoại, chặn ngoài hành lang 60 m hoặc vượt hai đầu, thông báo và gửi lại cùng mã. 4b thêm kết quả FIELD/DRONE về Case. 4b2 tách “nhóm đi đo” khỏi đổi quan hệ nguồn, có ví dụ R1/R2/AI1/C1 |
| 5a, 5b, 5c | 5a thể hiện tiếp nhận từng chặng và GPS riêng. 5b tách khung chưa duyệt với lỗi thật. 5c thay đúng clip và tính lại phần phủ, giữ các chặng tốt |
| 6a, 6a2 | 6a khảo sát toàn tuyến 0..n lỗi. Kiểm hành lang 60 m và hai đầu trước khi lập lỗi. 6a2 A chờ nhận hoặc đã từ chối → PM chọn B → xác nhận một lần → B chờ nhận → B nhận toàn gói. A đã nhận thì không có đường chuyển. B không có nhánh từ chối. Tách đồng bộ khỏi đổi nhân sự |
| 6b, 6b2 | 6b có bước PM nhập phương án sau đo, Supervisor xét từng dòng rồi chốt toàn đợt. 6b2 phân biệt làm lại một lỗi sau thi công và trả toàn đợt trước thi công. Tách hình riêng cho PM hậu kiểm Fast Track. Ghi rõ PM duyệt từng dòng Fast Track đã đồng bộ và chỉ duyệt NORMAL sau khi nộp đủ gói. |
| 7, 7a, 8, 8a | Bổ sung UC mới theo vai trò. “Báo lỗi phát sinh” có thể mở rộng “Đo hiện trường” hoặc “Thực hiện sửa chữa”. “Đánh giá điều kiện tại máy” là bước bắt buộc khi xét Fast Track. Không vẽ mọi nhiệm vụ đo đều bao gồm sửa |
| 9 + Table 27 | Bổ sung trước điều phối, chờ xác minh, kết quả đúng lần giao và công bố tiến độ. Tách trạng thái Case khỏi tiến độ các lỗi trong Report |
| 9a, 9a2 + Table 27a | Tách việc tổng với kết quả từng chặng. Có đủ bốn tệp chưa đồng nghĩa đủ phần đường. Không kết thúc khi còn khoảng hoặc dải thiếu |
| 9b, 10b + Tables 27b, 29a | Giữ state của job AI và GPS clip độc lập. Không thêm “PM duyệt lỗi” làm trạng thái job. Không thêm ngưỡng điện thoại vào state video |
| 9c, 10, 10a + Tables 27c, 28, 28a | Thêm đường đi A được PM xác nhận và B chuyển NORMAL. Chuyến đã kết thúc tại máy có thể còn chờ gửi. Bổ sung hình vòng đời đợt NORMAL và lần sửa Fast Track riêng, tránh nhét mọi trạng thái vào Repair Item. Tách chờ A, A từ chối, đã nhận và chờ B bằng điều kiện trên phân công. Dùng trạng thái hiện có kèm số lượt. Không tự đặt enum cho từng Crew. |
| 11, 12 + Tables 32, 32a, 32b | Sửa đường điều hướng theo vai trò. Từ đo hoặc sửa A mở B, lưu xong quay về đúng A. Có màn xác nhận ảnh sau, hộp thoại lý do, trạng thái mất mạng và gửi lại. Kiểm liên kết từ thông báo |
| 13–16 | UI-07 sơ đồ chặng. UI-08 GPS và phạm vi từng clip. UI-09 nguồn riêng và kết quả xác minh. UI-13 và UI-05 phân biệt quyền PM/Supervisor |
| 17–20 | UI-15 tiến độ bốn chặng. UI-17 nhập kích thước và thêm lỗi. UI-18 ảnh trước, hoàn thành, ảnh sau. UI-19/20 chụp tại chỗ, bổ sung, theo dõi 1/2 |
| Appendix A | Dẫn lại đúng Context RP1 sau khi sửa các luồng. Không vẽ thêm hệ thống ngoài chỉ vì có bảng mới |

**Quy cách nhóm áp dụng cho mọi RP.** Dùng Template v2, Sample và Guideline tương ứng, giữ style tiêu đề, caption, font, cỡ và khoảng cách. Dùng Draw.io đen trắng, link sửa đúng trang dưới mỗi hình. Đặt tiêu đề hình là “UML Activity Diagram with Swimlanes” và “UML State Machine Diagram” kèm đối tượng. Giữ tiêu đề mục của template. Với activity, tách kịch bản để mỗi hình có một điểm bắt đầu và một kết thúc, không dùng Merge Node, không dồn hai đường điều khiển thay thế thẳng vào Action. Theo quy ước nhóm, bỏ hình thoi trong activity và tách luồng chính và ngoại lệ thành các hình có điều kiện vào rõ ràng kèm bảng quyết định. Không biến việc chờ bổ sung thành kết thúc nghiệp vụ. Quy ước trình bày này là lựa chọn của nhóm. Kiểm tra từng ảnh ở kích thước in, đường không xuyên chữ hoặc box, chú thích nêu kết luận. Với use case, mũi tên include hướng về hành vi được dùng, extend hướng về ca cơ sở. Với state dùng `event [guard BR] / action`.

### 4.6. Mục 5–9 · Giao diện, tích hợp và ma trận

| UI | Thành phần cần có ở cả RP3, RP4 và prototype |
|---|---|
| UI-03, 19, 20 | Khoảng cách đến tuyến, độ chính xác, lý do chặn, yêu cầu chụp bổ sung, mã cũ và từng dòng tiến độ |
| UI-06–09, 14–15 | Bản đồ tuyến và dải, 4 chặng, bổ sung phần thiếu, danh sách nguồn, quyết định PM, bật/tắt heatmap và lọc thời gian. UI-14 mở tuyến hoặc đoạn thay điểm hẹn |
| UI-10, 16, 17 | UI-10 kiểm đủ bộ chính sách trước khi mở form. Thiếu thì hiện lý do và mở màn thiết lập đúng dự án. Chuyến có hoặc chưa có lỗi, đếm đã đo/còn lại, tình trạng tải chính sách, thêm lỗi mới, vòng 60 m, ảnh gốc, số đo theo loại và m³ nếu áp dụng, lý do đủ/không đủ. Hiện một chuyến đang giao và một Crew trên mỗi tuyến. Nếu đã có chuyến thì cho mở chuyến hiện tại. UI-10 và UI-12 dùng chung popup ở mục 1.3, hiển thị tên hai Crew và cảnh báo chỉ đổi một lần. Không thêm màn hình liên hệ. UI-16 phân biệt chờ nhận, đã nhận và bị thu hồi ngay lần kết nối lại. UI-16 hiện Nhận và Từ chối cho A, chỉ Nhận cho B. Mất mạng thì khóa Nhận nhiệm vụ cho mọi việc Crew, hiện lý do, không tạo lệnh chờ. Hiện hạn sửa nhanh theo nhiệm vụ, chính sách và bảo hành. Khi đã nhận, hiển thị trạng thái tải gói để Crew biết có thể đi offline hay chưa. UI-17 vẽ giới hạn hai đầu và hành lang tim tuyến tách khỏi vòng tham chiếu lỗi. |
| UI-18 | Hai nhánh NORMAL và Fast Track. Hiện phương án đã duyệt hoặc hướng dẫn theo chính sách. Có nút báo B và trở về A. Bấm hoàn thành mở bước ảnh sau rồi mới lưu kết quả. NORMAL hiện vòng tham chiếu 60 m, khoảng cách đến lỗi, giới hạn nộp 120 m và ảnh đối chiếu. Nút Chụp và Lưu nháp vẫn mở, nút Nộp ảnh bị khóa khi ngoài vùng hoặc không đủ dữ liệu. Fast Track chỉ lấy GPS ảnh trước. |
| UI-04, 05, 11–13 | NORMAL có phiên bản, nhận xét từng lỗi và quyết định cả đợt. Fast Track hiển thị PM duyệt hoặc chuyển NORMAL, Supervisor chỉ xem. Khi bị trả chỉ ra dòng và lý do. UI-12 cũng chặn giao khi thiếu bộ chính sách. Giữ tuyến đến khi Supervisor xác nhận hoàn tất. UI-12 chỉ chọn một Crew ở cấp gói. UI-13 tách khối lượng đã gửi, đã được PM chấp nhận và chuyển NORMAL. UI-12 chỉ chuyển toàn gói, hiển thị A, B và 0/1 hoặc 1/1 lượt. PM xem số dòng còn thiếu. Khóa duyệt NORMAL đến khi đủ gói. Khảo sát và Fast Track mở duyệt ngay từng dòng đồng bộ đủ. |
| UI-24, 25 | Hàng chờ từng vai trò. PM xem phiên bản đang phát hành, phiên bản từng việc và tiến độ đồng bộ. Supervisor chỉ xem danh mục, không có thao tác ghi |

**Đề xuất thêm UI-26…29** nếu prototype dùng màn riêng. UI-26 quản lý chính sách PM, UI-27 ghi lỗi mới Crew, UI-28 xác nhận hoàn thành và hàng chờ đồng bộ, UI-29 đối soát đợt trên bản đồ. Nếu dùng tab hoặc dialog, ghi mã con trên màn hiện có thay vì đếm trùng. Mỗi UI liên kết ít nhất một FR.

- [ ] **Table 33 và 33a.** IF-02, 04–06 thêm điều phối, quyết định đợt và bảng chỉ xem. IF-08/09/11 bổ sung lý do, sai số và tiến độ. IF-12–20 thêm chính sách, kho, liên kết xác minh và phương án. IF-21–24 thêm chặng, clip và phần thiếu. IF-25–29 thêm gói chính sách, số đo gốc, m³ nếu áp dụng, phát sinh, ảnh và biên nhận từng lỗi. IF-30–32 giữ nếu dịch vụ không thay đổi. IF-12–20 và IF-25–29 cần quyền nhận, từ chối, đổi, duyệt, lý do khóa cùng phiên bản tuyến và gói.
- [ ] **Tables 34, 34a.** NFR-01 kiểm quyền âm, NFR-02 giữ chuỗi AI thật, NFR-03 kiểm cả đợt NORMAL, NFR-04 giữ lịch, NFR-05 kiểm gửi trùng cả khi offline, NFR-06 kiểm nguồn GPS. Đề xuất đo số lần lệch kết quả Mobile/BE trên cùng bộ dữ liệu và số hồ sơ mất khi khởi động lại. Chưa có số đo thì ghi Pending.
- [ ] **Tables 36, 37, 38, 38a–c.** Mở rộng cả chiều BR → FR → UC → UI → test và chiều ngược. Đánh dấu yêu cầu mới đang thiết kế. Rà các câu đếm cố định 23 UC, 28 FR và số lượng UI sau khi quyết định thêm màn.

<a id="r4"></a>
## 5. RP4 v1.1 — Software Design Document

**Cách viết** · Mỗi thay đổi ghi rõ “Current implementation” và “Target design”. Không tự đặt tên API, khóa ngoại, lớp hay enum mới rồi trình bày như đã tồn tại.

### 5.1. Kiến trúc và dữ liệu

- [ ] **1.1–1.5.** Trên hình kiến trúc bổ sung vai trò tính tại Mobile, lưu bền cục bộ, đồng bộ và đối soát phía BE. Không vẽ cuộc gọi BE giữa bước đo đạt và bắt đầu Fast Track. Giữ deployment đang có nếu không đổi hạ tầng. Sửa ADR-03 Table 5 để tách điểm chụp, điểm lỗi, tim tuyến và quỹ đạo. Sửa ADR-04 Table 6 để giữ phiên bản giao việc, chính sách và ảnh. Thêm quyết định thiết kế về gắn phiên bản chính sách lúc giao và duyệt nguyên đợt. Không đổi ADR upload chỉ vì thay nghiệp vụ.
- [ ] **2.1 Figure 3.** Tách bốn quan hệ “nguồn → lỗi”, “chuyến → điểm cần đo”, “lỗi → lần thực hiện” và “phiên bản kế hoạch → các dòng NORMAL”. Một chuyến khảo sát độc lập có thể chưa có điểm. Không bắt buộc B mới phải có nguồn Reporter hoặc AI.

| Mục 2.2, hình và bảng | Bổ sung vào mô hình logic, dữ liệu và ràng buộc |
|---|---|
| 2.2-1 / 10A | Tuyến phiên bản, hình học, khoảng lý trình, bề rộng theo đoạn. Xác định mốc áp dụng cho lần điều phối và lần bay. Lưu bản tuyến giao Crew, hướng tuyến và hai mặt cắt đầu cuối để xét hành lang 60 m tại máy và BE. |
| 2.2-2 / 10B | Report, Case, yêu cầu bổ sung, lịch sử vị trí, liên hệ tới kết quả xác minh và các lỗi. Một Report có nhiều dòng tiến độ, một lỗi có nhiều nguồn. Không tự công bố dữ liệu nội bộ |
| 2.2-3 và 2.2-9 / 10C, 10I | Một việc tổng → nhiều chặng → clip và các lần thay thế. Quan hệ giữa chặng với khoảng giao trên đoạn và dải. Theo dõi bản clip hiệu lực duy nhất cho phần thay thế |
| 2.2-4 / 10D | Khung AI phải có quyết định PM. Nguồn Crew có đường lưu riêng ở BE, không giả định có thể ghi chung ngay vào bảng nguồn Reporter/AI. Heatmap đếm mã đã xác nhận |
| 2.2-5 / 10E | Chuyến 0..n quan sát, điểm gốc cho từng lỗi, mã cục bộ của B, mã Case nếu xác minh, số đo có đơn vị theo loại, công thức và thời gian. Cho thêm B trong tuyến khi đang sửa A. Một tuyến có nhiều chuyến theo thời gian, tối đa một chuyến đang được giao. Mỗi chuyến có tối đa một Crew hiện hành, tạm thời không có người thực hiện sau từ chối. Gắn một phiên bản chính sách dự án khi giao lần đầu. Khi nhận chỉ tải đúng bản đó. |
| 2.2-6 / 10F | Tách đợt NORMAL, phiên bản, danh sách, phương án, quyết định và lần sửa. Giữ lần Fast Track đã bị trả khi B chuyển NORMAL. Mỗi lỗi chỉ có một lần thi công đang hoạt động. Ghi Crew phụ trách ở cấp gói. Từng dòng kế thừa người thực hiện, giữ trạng thái riêng. Lưu lịch sử khi giao lại. Ghi quan hệ nhiệm vụ, phân công cũ và mới, PM thực hiện, thời điểm và số lượt đổi. Dùng sự kiện chuyển làm dấu vết xác nhận, không thêm trạng thái cuộc gọi. Mỗi bằng chứng lưu người tạo và phân công gốc riêng với người tải lên. Đếm lượt toàn nhiệm vụ, giữ mốc nhận đầu tiên, phiên bản gói và biên nhận kết thúc. Không tạo lượt mới khi A từ chối. Lưu sự kiện Supervisor xác nhận cuối để mở tuyến đúng một lần. |
| 2.2-7 / 10G | Ảnh gốc, ảnh trước, ảnh sau liên kết đúng lỗi, đúng lần. GPS tùy mục đích ảnh. Không sửa tọa độ gốc của A khi thêm ảnh. Không yêu cầu GPS sau Fast Track |
| 2.2-8 / 10H | Chính sách và công thức có phiên bản, phạm vi Crew và thiết bị, số đo từng lỗi và mã lần thực hiện, ba mốc hiệu lực nhiệm vụ, chính sách và bảo hành, hồ sơ chờ gửi, khóa chống lặp và biên nhận. Mất phản hồi phải đọc lại được kết quả |

**Khởi tạo lại dữ liệu** · Dự án cho phép dựng lại database đã xác định cho đợt cập nhật. Không yêu cầu chuyển hồ sơ nghiệp vụ từ bản cũ sang bản mới. Nếu cần tra cứu để đối soát, mở bản phục hồi riêng. Khi thiếu sai số, giữ nhãn chưa có dữ liệu, không tự gán 0 m. Quy tắc giữ lịch sử và phiên bản vẫn áp dụng cho mọi hồ sơ mới trong cùng đợt vận hành.

### 5.2. Thiết kế lớp, sequence và thuật toán

**3.1 Figures 3.1-1…10, Tables 11A–K.** 11A–C chịu trách nhiệm GIS, Case và chặng. 11D/I kiểm job, nguồn và quyết định. 11E xử lý chuyến, A/B và kết quả xác minh. 11F/J xử lý chính sách, lần sửa và quyền chốt đợt. 11G/H quản bằng chứng và chống trùng. 11K giữ xác thực, bổ sung quyền nhận thông báo đúng người. Tách caption “Figure 3.1-3” đang nối sát phần “Table 11B” trong văn bản trích xuất, kiểm lại bằng mắt trong Word.

| Mục 3.2 | Lifeline, thông điệp hoặc ngoại lệ cần sửa |
|---|---|
| SD01, SD26a/b, SD27a/b, SD28a/b | Một nhiệm vụ, chặng chính, kiểm GPS từng clip, cộng phần phủ hợp lệ, yêu cầu bổ sung có quan hệ đến phần thiếu. Kiểm tra phần còn thiếu sau khi nộp lại |
| SD02–04, SD05a/b, SD06, SD23 | Giữ xác minh upload và retry. Truyền đúng định danh clip và phiên bản. Kết quả muộn của bản đã thay không được ghi đè |
| SD07, SD29a/b | PM quyết định khung hình, giữ nguồn và mốc. Một khung chưa duyệt không trở thành lỗi |
| SD08, SD09, SD24 | Bổ sung bước Supervisor kiểm điều phối và trả bổ sung. SD09 nhận kết quả FIELD/DRONE của đúng Case. SD24 công bố từng dòng, không gửi thông báo hoàn tất sớm |
| SD21, SD10, SD11 | Kiểm đủ bộ chính sách trước khi tạo và giao. Cho phép giao khảo sát trống, gắn bản lúc giao và tải đúng bản đó lúc nhận, ghi nhận B, duyệt ngay từng kết quả khảo sát đã đồng bộ đủ. Chuyến 0 lỗi không thay thế kết quả xác minh của Case. Kiểm tra xung đột giữa khảo sát hoặc đo với NORMAL ở cả hai chiều trong cùng thao tác lưu. Mọi nhiệm vụ Crew phải nhận online trước khi bắt đầu. Nếu hai yêu cầu đồng thời thì trả cho bên còn lại mã chuyến hiện hành. SD21 chỉ gửi yêu cầu chuyển khi PM bấm xác nhận. BE kiểm lượt, quyền và phiên bản trong yêu cầu này. Kiểm chưa từng nhận. Kết thúc A nếu còn hiệu lực và tạo B trong một giao dịch, lỗi thì hoàn tác cả hai. Sau từ chối đọc lịch sử để tính lượt, không dựa vào số phân công còn hiệu lực. |
| SD16 | Vẽ lại đoạn bắt đầu. Hiện mô tả service kiểm tại START. Đích mới là Crew → Mobile → chính sách đã lưu → kiểm số đo, điều kiện dừng riêng của lỗi và quyền hiện hành → ảnh trước → ghi bắt đầu tại máy. Không chèn yêu cầu tạo RepairItem từ xa. Dùng hạn sớm nhất của nhiệm vụ, chính sách và bảo hành, không giới hạn 24 giờ |
| SD22, SD13, SD18, SD19 | Bấm hoàn thành, chụp sau, lưu theo lỗi, đồng bộ từng lần. Có nhánh mất phản hồi, mất mạng, đổi thiết bị và bản đã nhận. B đã sửa không sinh nhiệm vụ chờ sửa · SD18/19 kiểm phân công nguồn khi ghi, kể cả nhập hộ. Khi nhận và chuyển đồng thời, chỉ một giao dịch được ghi. Từ chối mọi dữ liệu chưa nhận việc. Phản hồi theo từng mục, không tự gửi lại bản bị thu hồi. SD13 khóa ảnh theo mã lỗi và lần thực hiện. Mobile đo trước khi đưa ảnh vào hàng gửi. Vẽ riêng các nhánh cho nộp, cảnh báo vẫn nộp, ngoài vùng hoặc thiếu GPS chỉ lưu nháp. BE kiểm tra lại khi đồng bộ theo mục 2.1. |
| SD14, SD17 | Giữ PM xác nhận Fast Track. Bổ sung “yêu cầu sửa lại → cùng lỗi chuyển NORMAL”, Supervisor chỉ xem. Không trộn “thiếu ảnh” với “thi công không đạt” |
| SD20, SD12, SD25 | Sau bước PM hậu kiểm mới lập đợt NORMAL. Supervisor nhận xét từng dòng, kiểm đủ cùng phiên bản rồi mới chốt. Trả một dòng ngăn giao cả đợt, kể cả khi gọi trực tiếp chức năng giao. Khi đã duyệt, chỉ chọn một Crew cho trọn gói. Trước khi giao, kiểm tra từng lỗi có thể thi công và tuyến không còn khảo sát hoặc đo. Kiểm tra cả yêu cầu giao theo dòng để tránh phân công khác nhau trong cùng gói. SD25 chỉ chuyển trước nhận hoặc sau lần từ chối đầu. Chuyển toàn gói trong một giao dịch, giữ nguyên lịch sử người tạo, không đặt lại lượt đổi khi gửi lại. NORMAL chỉ nhận trực tuyến một lần cho cả gói. Nếu mất phản hồi, đọc lại đúng phân công trước khi bắt đầu offline. Không lặp lệnh duyệt từng hạng mục. Sau thi công, khóa tuyến qua các vòng sửa lại đến khi Supervisor xác nhận hoàn tất. |
| SD15 | Sau khi cả gói nộp đủ, PM duyệt từng dòng rồi Supervisor xác nhận cuối NORMAL khi các dòng đạt. Không gọi SD15 cho Fast Track. Sau thi công, chỉ dòng chưa đạt quay lại xử lý |

**3.3 Algorithm Design.** Giữ Algorithm 1 “Find possible reporter matches” và 100 m. Thêm các thuật toán dưới dạng bảng quyết định hoặc pseudocode. Chưa cần viết mã triển khai.

1. **Điều phối** · Kiểm chất lượng điểm, hai đầu tuyến và khoảng cách đến tim tuyến ≤60 m trước khi ghi. So bằng mét chưa làm tròn. Tính lại khi bổ sung hoặc chọn dự án khác. Thiếu hình học thì yêu cầu sửa dữ liệu tuyến.
2. **Độ phủ** · Cắt quỹ đạo hợp lệ theo từng khoảng đoạn và dải, hợp các khoảng trùng nhau, trừ khỏi phạm vi cần phủ. Không lấy tổng chiều dài clip để kết luận. 3+3+3+1 km là kế hoạch mẫu cho tuyến 10 km. Bề rộng có thể làm phát sinh yêu cầu phủ thêm.
3. **Tính tại Mobile** · Kiểm tra đã nhận online, hạn nhiệm vụ, hiệu lực chính sách và bảo hành theo [mục 11.2](#ft-window). Không cộng 24 giờ vào lúc tải hay bắt đầu đo để cắt ngắn quyền. Gói chính sách phải ghi loại lỗi, đơn vị đầu vào, đại lượng xét, công thức có phiên bản, toán tử so sánh, giới hạn riêng của từng lỗi, điều kiện dừng và hướng dẫn thi công. Nếu chính sách dùng thể tích khối hộp và đầu vào là mm thì `V(m³) = dài × rộng × sâu / 1.000.000.000`. Ví dụ 500 × 300 × 40 mm = **0,006 m³**. Đây là ví dụ tính toán, không phải ngưỡng được phép sửa. Không suy diễn công thức này cho mọi dạng nứt hay dùng như tiêu chuẩn kỹ thuật.
4. **Đồng bộ** · Mobile gửi số đo gốc theo loại, m³ nếu áp dụng, đơn vị, phiên bản, lý do, ảnh và mã lần thực hiện. BE kiểm lại theo đúng công thức đã dùng khi nhận hồ sơ, không buộc Crew đợi phản hồi trước khi sửa. Nếu lệch thì giữ chứng cứ và báo PM đối chiếu. Không xóa việc đã làm, sinh lần sửa mới hoặc cộng khối lượng lần hai.
5. **Chốt đợt** · Kiểm phiên bản còn hiệu lực, danh sách đầy đủ và mọi dòng NORMAL đạt. Còn dòng chưa xem thì chờ. Một dòng bị trả thì trả toàn bộ. Loại Fast Track đã được PM xác nhận khỏi phép kiểm. Chỉ mở giao việc sau khi ghi thành công quyết định toàn đợt.
6. **Tổng hợp cho PM** · Đề xuất tính mỗi lần Fast Track đã đồng bộ theo một mã thực hiện duy nhất, đếm số lỗi theo mã lỗi riêng biệt. Khi PM chuyển lỗi sang NORMAL, giữ lần cũ trong lịch sử và tách khỏi tổng Fast Track được chấp nhận. Chỉ cộng m³ với m³. Không cộng chung chiều dài, diện tích hoặc hồ sơ chưa có kết quả tính. Hiển thị thời điểm đồng bộ gần nhất và cho mở danh sách tạo nên tổng.
7. **Phạm vi Crew · đề xuất tính hình học** · Dùng bản tim tuyến có thứ tự và cùng phép đo theo mét ở hai đầu BE và Mobile. Tạo hành lang hai bên 60 m với đầu cắt phẳng vuông góc hướng đi, không bo tròn hoặc nối dài qua hai đầu. Giữ phần biên. Với tuyến cong, tính khoảng cách tới từng đoạn hữu hạn và xử lý đoạn nối trong tuyến, không cắt cả tuyến cong theo hai nửa mặt phẳng vô hạn. Không chỉ so khoảng cách tới điểm gần nhất đã bị ép về mốc đầu hoặc cuối. Bản tuyến rỗng, mất hướng, điểm thiếu sai số hoặc phiên bản không đúng thì không kết luận trong tuyến. Dùng bộ điểm mẫu giống nhau trên máy và BE.
8. **Quyền đổi và duyệt** · Dùng lịch sử lần giao đầu, thời điểm nhận và số lượt trên toàn nhiệm vụ. Không suy từ việc không còn phân công hiện hành sau từ chối. Trước mỗi lệnh ghi, tính lại quyền theo [mục 1.3](#handover). Khi PM duyệt NORMAL, kiểm phiên bản gói và đủ tất cả dòng bắt buộc trong cùng giao dịch. Với khảo sát và Fast Track chỉ kiểm dòng đích.
9. **Ảnh sau NORMAL** · Mobile kiểm mã lỗi, lần thi công, thời gian, điểm gốc và chất lượng tọa độ ảnh trước khi tính khoảng cách. Nếu chưa so được thì giữ nháp. Nếu trên 120 m thì chặn nộp. Nếu trên 60 m đến hết 120 m thì cho nộp kèm cảnh báo. Còn lại cho nộp bình thường. Chỉ ảnh được nộp mới vào hàng chờ đồng bộ. BE áp dụng cùng phép kiểm. Không so lại bằng vị trí thiết bị lúc gửi.

### 5.3. Hợp đồng và dấu vết

- [ ] **3.4 Tables 12A–G.** 12A mô tả phiên bản và gửi lặp. 12B chặng, phạm vi và gói công việc. 12C điều phối, lý do trả, nguồn và tiến độ. 12D phiên bản lúc giao, số đo, hậu kiểm và phiên bản đợt. 12E bằng chứng theo lần và GPS có điều kiện. 12F thông báo, giữ nháp và cách thử lại. 12G quyền và tương thích. Ghi đầu vào, đầu ra, bên gọi, phép kiểm, lỗi và tác dụng phụ. Mọi đường dẫn hoặc mã lỗi mới phải ghi “proposed” tới khi có hợp đồng.
- [ ] **3.5.** Sửa cả mô tả, Feedback, hình và link theo bảng UI mục 4.6. Tìm cụm `meeting or access point` ở UI-14 để bỏ. UI-16 không cố định chế độ Fast Track trước lúc đo. UI-17 có tính m³. UI-18 có xác nhận ảnh sau. UI-13 giữ PM quyết định. Kiểm UI-24/25 của RP3 được ánh xạ rõ dù RP4 đang liệt kê chi tiết đến UI-23.
- [ ] **3.6 và 4, Tables 13A–H.** Gắn AI vào clip và quyết định PM. Sửa đoạn “28 FR / 23 UC / 21 UI references” bằng số đã kiểm kê theo phạm vi từng bảng. Đừng mặc định số UI tham chiếu bằng tất cả màn hình. 13H giữ mốc thực thi cũ và một dòng riêng chưa kiểm cho bản mới.

<a id="r5"></a>
## 6. RP5 v1.6 · Word và hai workbook

### 6.1. Word — Software Test Documentation

| Mục | Cách sửa |
|---|---|
| 1, Table 2 | Thêm bộ thử có tọa độ tham chiếu, sai số mô phỏng, tim tuyến, bốn clip, ba nguồn, hai phiên giao việc, bản chính sách và dữ liệu kiểm tổng sau khi đồng bộ. Tách fixture khỏi ảnh hiện trường thật |
| 2, Tables 3–5 | Giữ ca cũ theo phiên bản. Chép các ca mới từ mục 6.3 thành thiết kế Pending. Sửa cả đường chính, ngoài biên, quyền bị từ chối, chuyển trạng thái cấm và thao tác gửi lặp. Giữ ca NORMAL end-to-end |
| 3, Tables 6–9 | Giữ RUN-CI-02, RUN-CI-04 và số liệu lịch sử riêng. Khi đổi phạm vi, chốt lại Commitment, đếm lại tính năng bắt buộc, workflow, transition và NFR. Không dùng số Pass cũ cho expected result mới |
| 4, Table 10 | Chỉ ghi defect có bước tái hiện và kết quả thực tế. Khác biệt giữa yêu cầu sắp đổi với BE cũ là khoảng cách phạm vi, không tự chuyển thành lỗi đã mở |
| 5, Table 11 | Thêm phép đo số m³ lệch, hồ sơ mất, bản ghi lặp, hành động bị từ chối, đợt bị giao trước duyệt và sai nguồn. Ghi tử số, mẫu số, môi trường và bằng chứng sau chạy |
| 6, Table 12 | Bổ sung kịch bản mất mạng khi đo, phát hiện B khi sửa, trả toàn đợt, chụp ảnh và đồng bộ. Chưa có biên bản thì giữ Pending |
| 7–7.3, Tables 13–14 | Thêm FR, BR, UI, SD và mã test mới. Giữ TC-BE-FIELD-01/02 và TC-BE-FAST-01 đúng phạm vi. Không viện dẫn ba ca đó để kết luận đã kiểm Fast Track offline theo thiết kế này |

**Số liệu chỉ dùng làm mốc đối chiếu.** v1.6 hiện ghi 245 thiết kế, gồm 225 thuộc phạm vi tạm tính và 20 bổ sung, 30 có Pass và 215 Pending. Mức tối thiểu 217 dựa trên 26 × 7 + 4 + 25 + 6. FR-11 và FR-28 là Should trong RP3 nên việc danh sách bắt buộc không có F-11 và F-28 chưa phải lỗi. Không tự thêm cả 17 FR đề xuất vào nhóm Must. Nếu nhóm thay đổi cam kết, tính lại từ tập đã duyệt. 55 ca dưới đây là bộ khởi đầu, chưa đủ để xác nhận mọi chỉ tiêu SEP490.

**Mốc thực thi.** RUN-CI-02 có 4.247 lượt đạt trong 4.248, một lượt bỏ qua. RUN-CI-04 tại `e56c53e1` có 23/23 job thành công, 4.281 đạt trong 4.282 lượt, không thất bại và một bỏ qua. Mốc Ubuntu `b8bb9d31` là bằng chứng khác. 1.532 lượt trong bản rà BE là tập chọn lọc theo hành vi cũ, không cộng vào CI hay thay UAT.

### 6.2. Test Cases v1.6.xlsx · Địa chỉ cần mở

**Sửa trước tiên ở `Commitment!C25`.** Ô hiện ghi “The system shall permit inference when usable telemetry is missing.” Câu này trái RP3 FR-15, BR-12, chính các ca 98–104 và Function14 trong Unit Test. Thay bằng câu sau, giữ F-15.

> The system shall check GPS coverage per submitted clip before admitting AI, expose the outcome and support linked supplementary footage for source faults.

| Sheet và hàng của bản gốc | Việc cần làm |
|---|---|
| Commitment 12–16, 17–22, 23–27, 28–37 | Lần lượt đối chiếu phạm vi tuyến, Reporter, Drone/AI, Crew/NORMAL. Không thay quy tắc GPS của video bằng GPS điện thoại |
| Commitment 38–62, 63–66, 67–72 | Bổ sung transition thực sự có trong RP3. WF-04 hàng 66 cần nhánh sau đo. Kiểm NFR-03/05/06. Từ hàng 73 còn chỗ trong dải đếm tới 111. Không ghi đè các cột công thức |
| Test Cases 6–40 | FR-01–05, kiểm biên lịch và giao lại chặng. Không cần sửa toàn bộ ca dự án nếu đầu ra không đổi |
| Test Cases 41–83, 235 | FR-06–12 và TC-R3-08-ST. Bổ sung sai số 60 m, hành lang 60 m và giới hạn hai đầu, yêu cầu Supervisor và kết quả về Case. Giữ dòng 69–75 cho BR-09 gợi ý nearby |
| Test Cases 84–118, 236–242 | FR-13–17 và TC-BE-GPS-01…07. Tách GPS theo thời gian với độ phủ theo khoảng. Không đổi test thiếu GPS ảnh hiện trường thành thiếu telemetry video |
| Test Cases 119–146, 147–181 | FR-18–21 cho đo và FR-22–26 cho sửa. Tách PM hậu kiểm và Supervisor duyệt. Không để các dòng cũ suy ra trả một lỗi vẫn giao được lỗi khác |
| Test Cases 182–197, 198–224 | Rà các ca upload và ca hỗ trợ theo mã, các chuyển Case và Field Task. Giữ quyền Reporter và chống ghi đè, thêm chuyển cấm cho đợt và Fast Track |
| Test Cases 225–228, 229–234 | Bốn workflow E2E và sáu NFR. Thêm dữ liệu thử vào workflow tương ứng, phân biệt kết quả tại máy và đã đồng bộ |
| Test Cases 243–250 | Giữ bằng chứng DATE, FIELD, DRONE, FAST gắn với lần chạy cũ. Hàng 250 kiểm late claim, không chứng minh B được sửa ngay |
| Test Cases 251–305 | Vùng trống có công thức cột X. Đề xuất dùng 251–305 cho 55 ca dưới đây. Không chèn đè cột X. Nếu quá 305, mở rộng cả công thức đếm, validation, bộ lọc và định dạng |
| Demo Scenarios 6–13 | Giữ DS-01a/b…04a/b cho lịch sử. Bổ sung DS-02c bổ sung vị trí, DS-03c tuyến 4 chặng, DS-04c chuyến 0 lỗi, DS-04d A+B offline, DS-04e trả đợt, DS-04f giao trước và sau khi đổi phiên bản. Mở rộng sheet khi thiếu dòng |
| Test Runs 6–13 và BE Validation 6–11 | Không sửa kết quả cũ. Dùng hàng chạy mới khi có SHA, thiết bị, thời điểm, người chạy và biên nhận. Kiểm riêng các hàng 7, 8, 10, 11 về Field, số đo, thời gian, GPS |
| Test Statistics 7–19, 21–41 và từ 45 | Đối chiếu số ca với phạm vi đã ký. Một số công thức đếm riêng Round 2. Không coi Round 3 là Round 2. Rà tiêu đề và ô mô tả tĩnh tại Test Cases hàng 2 |
| Design Trace 2–10 | Thêm dòng cho SD09, SD16–18, SD20/12/25, phân chặng và heatmap. Cột bằng chứng để Pending đến khi có kết quả |

**Cách điền từng ca.** A mã, B mô tả, C mã cam kết, D loại test theo danh mục có sẵn, E workflow cha, F mức test, G kỹ thuật, H FR/BR/UC, I điều kiện trước, J thao tác, K dữ liệu, L kết quả mong đợi, M tự động/thủ công, N phụ trách. Để trống O–W cho đến khi chạy. X tự tính Pending. Y mã lỗi khi có, Z ghi phiên bản và đường dẫn minh chứng. Không chép kết quả vòng cũ sang hàng mới.

### 6.3. Danh sách 55 ca đề xuất · Chưa chạy

Khi một dòng có nhiều giá trị biên, ghi riêng kết quả từng bộ dữ liệu hoặc tách thành ca con nếu cần. Tên mã chỉ phục vụ lập kế hoạch. Ca 45 kiểm tra việc cũ đồng bộ sau khi PM phát hành bản mới.

| Hàng | Mã đề xuất | Liên quan | Đầu vào và thao tác | Kết quả cần quan sát |
|---:|---|---|---|---|
| 251 | TC-RG-01 | FR-42 | Tuyến 10 km, bề rộng đổi tại 2,6 và 3,4 km, nộp 4 clip | Một việc, 4 chặng chính. Đoạn cắt km 3 nhận 400 m mỗi bên, không yêu cầu 4 clip mỗi đoạn |
| 252 | TC-RG-02 | FR-42 | Đủ 4 clip nhưng trùng 100 m và thiếu 100 m | Chỉ ra chính xác khoảng thiếu, chưa báo hoàn tất |
| 253 | TC-RG-03 | FR-15/42 | Clip 3 thiếu GPS, clip 1, 2, 4 tốt | Ba clip tốt tiếp tục, clip 3 không vào AI. Nộp lại clip 3 vẫn giữ các kết quả tốt. Thử lại cùng tệp khi đứt mạng, nộp bản mới khi tệp hỏng và thêm phần thiếu khi chưa phủ đủ. Kết quả AI cũ đến muộn không được tính lại |
| 254 | TC-RG-04 | FR-05/42 | Giao lại chặng, Operator cũ gửi sau đó | Không ghi đè phần mới. Điều hướng của Operator mới đến tuyến hoặc đoạn, không cần điểm hẹn |
| 255 | TC-RG-05 | FR-06/38 | Sai số điện thoại 59,99 m, 60 m, 60,01 m | Hai điểm đầu đủ điều kiện về chất lượng, điểm cuối yêu cầu lấy lại. Không tự tạo lỗi B |
| 256 | TC-RG-06 | FR-06/38 | Ảnh thiếu vị trí, điểm cũ hoặc thiếu chỉ số sai số | Giữ nháp và ảnh. Hồ sơ cũ chưa được chuyển dự án, hỗ trợ bổ sung |
| 257 | TC-RG-07 | FR-09/38 | Điểm Reporter đạt chất lượng, cách tim 59,99 m, 60 m, 60,01 m, 145 m và điểm vượt quá cuối tuyến 1 m | Chỉ hai điểm đầu trong hai mặt cắt được chuyển. Các điểm khác bị chặn. Nêu lý do, chọn lại dự án hoặc bổ sung trên cùng hồ sơ |
| 258 | TC-RG-08 | FR-09/38 | Điểm nằm gần giữa cạnh dài của đường gấp khúc, có hai dự án phù hợp | Tính đến đoạn gần nhất. Supervisor chọn đúng dự án, không tự gán theo đỉnh gần nhất |
| 259 | TC-RG-09 | FR-08/38 | Supervisor yêu cầu bổ sung trước điều phối, Reporter nộp lại | Cùng Report và lịch sử lý do. Đo lại điểm mới, không tự duyệt |
| 260 | TC-RG-10 | FR-08/38 | Reporter khác gửi thay hoặc gửi bản cũ | Không thay đổi hồ sơ. Người nộp đúng có thể tải lại và bổ sung |
| 261 | TC-RG-11 | FR-39 | FIELD đã xác minh có lỗi A, đúng K17 và lần giao | PM kết luận có lỗi mà không đổi phương thức. Không báo đã sửa |
| 262 | TC-RG-12 | FR-39 | DRONE đủ phần phủ và PM xác nhận không có lỗi | Cho kết luận có lý do. Thiếu phần phủ thì vẫn chờ |
| 263 | TC-RG-13 | FR-39 | Kết quả của dự án khác, lần giao cũ hoặc chưa đồng bộ | Không tự đóng K17, hiện rõ phần còn thiếu |
| 264 | TC-RG-14 | FR-29/37 | R1 và AI1 chỉ A, R2 và Crew1 chỉ B, mỗi lỗi có 3 ảnh | Giữ 4 nguồn và 2 mã thực tế, heatmap đếm 2. Đổi trạng thái A không đóng B |
| 265 | TC-RG-15 | FR-17/37 | Khung AI chưa duyệt, bị loại rồi một khung khác được PM chấp nhận | Chỉ lỗi thực tế được xác nhận mới tăng số đếm. Thêm ảnh cùng lỗi không tăng |
| 266 | TC-RG-16 | FR-07/40 | Một Report có A xong và B đang NORMAL | Hiển thị 1/2. Khi B hoàn tất chỉ gửi một thông báo hoàn tất, kể cả gửi lại |
| 267 | TC-RG-17 | FR-30 | Chuyến khảo sát không có lỗi gốc, không phát hiện gì | Đóng chuyến 0 lỗi, không tạo lỗi giả, không đóng Case gần đó |
| 268 | TC-RG-18 | FR-30/31 | Chạy cùng bộ điểm online và offline ở 59,99 / 60 / 60,01 m từ tim tuyến, đúng đầu hoặc cuối, quá mỗi đầu 1 m, đoạn cong và đoạn đổi bề rộng | Chỉ giữ điểm giữa hai mặt cắt kể cả biên và cách tim ≤60 m. Điểm ngoài không tạo lỗi, báo PM, sửa nhanh hoặc vào heatmap. Dòng khảo sát đủ có thể duyệt ngay khi chuyến mở |
| 269 | TC-RG-19 | FR-31/33 | Đang đo A phát hiện B đạt chính sách, tắt mạng | Tạo B và sửa ngay. Không xin duyệt từng lỗi, không cần lệnh sửa tạo trước. Trở về A đúng bước |
| 270 | TC-RG-20 | FR-31/34 | Đang sửa NORMAL A, phát hiện B đủ Fast Track | Xử lý B độc lập, giữ nguyên kế hoạch NORMAL và tiến độ A |
| 271 | TC-RG-21 | FR-31/33 | B vượt ngưỡng hoặc thiếu số đo bắt buộc | Không mở sửa ngay. Lưu B và lý do cho PM, không tự giao NORMAL |
| 272 | TC-RG-22 | FR-31 | Hai vết khác nhau trong 20 m, rồi một quan sát mới trong tuyến cách gốc A 60,01 m sau lấy lại | Trong vòng được chọn B riêng. Ngoài vòng không ghi đè A. Ảnh và số đo đúng từng lỗi |
| 273 | TC-RG-23 | FR-32 | T1 giao lúc 07:00 theo V1. T1 còn hoạt động nên thử phát hành V2 lúc 09:00 bị chặn. Sau khi T1 đóng, PM phát hành V2 rồi giao T2 trên tuyến trống. T1 và hồ sơ B dùng V1; T2 dùng V2. Web chỉ cho Supervisor xem, BE từ chối mọi thao tác ghi trực tiếp, dữ liệu không đổi |
| 274 | TC-RG-24 | FR-32/44/45 | Từ trang đo, khảo sát, xác minh FIELD, giao NORMAL và API trực tiếp, thử bộ rỗng, thiếu một loại dù chỉ đo loại đã có, nháp, thu hồi, lỗi tải, phát hành bản đủ sáu dòng đồng thời với giao việc và quay lại form | Chưa đủ thì không tạo hay giữ tuyến. Thiếu loại thì chỉ rõ và chuyển PM đến thiết lập. Lỗi tải cho thử lại. Khi đủ, kiểm lại phiên bản và chỉ ghi một nhiệm vụ. Drone độc lập không bị chặn |
| 275 | TC-RG-25 | FR-33 | Cùng Crew nhận việc, tải chính sách rồi tắt mạng và đo nhiều lỗi. Thử ở giờ thứ 25 của nhiệm vụ 72 giờ, rồi thử khi từng điều kiện lần lượt hết hiệu lực | Xét riêng từng lỗi, không cần PM duyệt trước. Giờ thứ 25 vẫn được sửa nếu đủ điều kiện. Hết hạn nhiệm vụ, chính sách hoặc bảo hành thì dừng cấp quyền sửa mới, giữ hồ sơ đã làm |
| 276 | TC-RG-26 | FR-33 | Ổ gà 500 × 300 × 40 mm. Dùng giới hạn mẫu bằng từng giá trị này và 0,006 m³. Checklist đủ rồi thử bỏ một mục | Kết quả 0,006 m³. Khi dùng phép so ≤ thì chỉ đạt khi cả bốn giới hạn và toàn bộ checklist cùng đạt |
| 277 | TC-RG-27 | FR-33 | Lần lượt vượt riêng chiều dài, rộng, sâu, thể tích. So thêm case đúng biên và lệch 0,000000001 m³ | Chỉ tiêu nào vượt cũng chặn Fast Track. So trước khi làm tròn, hiện đúng lý do. Xem bảng mục 14 |
| 278 | TC-RG-28 | FR-33 | Thiếu, âm, bằng 0, sai đơn vị, checklist false hoặc chưa biết, kết quả m³ tính sai | Không tự cho sửa. Giữ ảnh và số đo, cho báo PM, không tạo yêu cầu duyệt trước khi sửa nhanh |
| 279 | TC-RG-29 | FR-33/35/43 | Ba lỗi đạt chính sách lần lượt là 0,006, 0,004 và 0,005 m³. Gửi hai lỗi trước rồi gửi lỗi cuối hai lần | Cả ba được sửa ngay. PM thấy 0,010 rồi 0,015 m³ trên 3 lỗi. Gửi lại không tăng số lỗi hoặc khối lượng |
| 280 | TC-RG-30 | FR-30/44 | Hai phiên PM cùng giao khảo sát trên một tuyến cho hai Crew, sau đó thử giao lại khi chuyến trước đã kết thúc. Thử giao khảo sát hoặc đo và NORMAL theo cả hai thứ tự trên cùng tuyến, rồi trên hai tuyến khác nhau | Cùng tuyến phải chờ việc trước kết thúc. Hai tuyến độc lập không khóa nhau. Lần đầu chỉ có một chuyến được giao cho một Crew. Yêu cầu trùng thấy mã đang hoạt động. Với NORMAL, thử sau khi nộp đủ, PM duyệt đủ và đang làm lại. Chỉ khi Supervisor xác nhận hoàn tất mới giao chuyến kế tiếp |
| 281 | TC-RG-31 | FR-34 | Fast Track thiếu GPS trước, sau đó có điểm đủ điều kiện | Chưa cho bắt đầu khi thiếu. Khi đủ thì sửa, ảnh sau không có GPS vẫn nộp được |
| 282 | TC-RG-32 | FR-34 | Bấm Hoàn thành rồi thoát trước ảnh sau | Mở lại đúng lần sửa tại bước xác nhận, không tạo lần mới, chưa báo đã xong |
| 283 | TC-RG-33 | FR-35 | A và B đã làm ở máy, B thiếu một ảnh khi đồng bộ | A có biên nhận riêng. B còn chờ, gửi lại đúng phần thiếu, không tạo nhiệm vụ sửa B lần hai |
| 284 | TC-RG-34 | FR-35 | BE đã lưu nhưng máy mất phản hồi và gửi lại | Một hồ sơ, một lần cộng khối lượng, cùng kết quả, không gửi hai thông báo |
| 285 | TC-RG-35 | FR-35 | Tắt app sau chụp, khởi động lại và có mạng | Không mất ảnh, mốc hoặc số đo. Tọa độ lúc gửi không thay tọa độ chụp |
| 286 | TC-RG-36 | FR-19/35 | A còn chờ nhận, mất mạng. PM chuyển B. Máy A cũ gửi lệnh nhận, bắt đầu, ảnh tải dở, lỗi mới và bổ sung | Không cấp quyền A. Từ chối dữ liệu cũ, không cộng m³ hay cập nhật Case. Thử lại khi A đã nhận trên BE trước khi mất mạng thì PM không thể chuyển và A đồng bộ được |
| 287 | TC-RG-37 | FR-36 | Hai dòng Fast Track thuộc chuyến còn mở. D1 đủ, D2 đang gửi. Lặp với D1 phát hiện lúc đang làm NORMAL | Duyệt D1 ngay. D2 đủ mới được duyệt. PM yêu cầu sửa lại D2 thì đưa D2 sang NORMAL cùng mã, giữ lịch sử. Supervisor chỉ xem |
| 288 | TC-RG-38 | FR-36 | Supervisor thử duyệt hoặc trả Fast Track | Chỉ xem được bản đồ và hồ sơ, không ghi quyết định |
| 289 | TC-RG-39 | FR-41 | Supervisor đánh dấu B đạt nhưng trả C | Trả toàn bộ phiên bản B+C. Không giao được B kể cả qua đường gọi trực tiếp. Thử lỗi giữa lần ghi, hai tab và mất phản hồi. Không có kết quả duyệt một phần, không phát hai thông báo |
| 290 | TC-RG-40 | FR-41 | PM sửa C rồi chỉ nộp C hoặc gửi lại bản cũ | Không đủ danh sách thì chưa chốt. Bản mới có đủ B+C được xem lại. Bản cũ chỉ đọc |
| 291 | TC-RG-41 | FR-22/24 | Toàn bộ lỗi được PM chấp nhận Fast Track | Không có đợt NORMAL rỗng, không có hàng chờ duyệt của Supervisor |
| 292 | TC-RG-42 | FR-24/25/45 | Giao NORMAL có D1–D3. Thử chuyển riêng D2, nộp 2/3, rồi 3/3 còn một ảnh đang xác minh. Thử duyệt D1 qua Web và API, sau đó nộp đủ gói | Cùng một Crew xem phương án từng lỗi. Không chia gói. Khóa duyệt trước khi BE nhận đủ gói. Sau đó duyệt từng dòng. Trả D3 sau thi công không mở lại D1 và D2 đã đạt. D3 làm lại trên cùng gói, giữ tuyến đến xác nhận cuối của Supervisor |
| 293 | TC-RG-43 | FR-25 | NORMAL D1 tại 60 / 60,01 / 80 / 120 / 120,01 m. Thử offline, nhiều ảnh, ảnh gần D2 hơn, thiếu GPS, API cũ và đồng bộ sau khi rời hiện trường | 60 m nộp bình thường. 60,01 m, 80 m và 120 m nộp kèm cảnh báo. 120,01 m chỉ lưu nháp, không xếp hàng, BE từ chối nếu gửi trực tiếp. Không đổi mã D1. Dùng vị trí lúc chụp. Khi thiếu ảnh hợp lệ, không mở duyệt gói |
| 294 | TC-RG-44 | FR-25/26 | Cả gói NORMAL đã nộp đủ. B đạt, C cần thi công lại khi kiểm tra sau sửa | Chỉ C phải làm lại, không mất kết quả B. Phân biệt với trả toàn kế hoạch trước thi công |
| 295 | TC-RG-45 | FR-32/35 | T1 nhận V1, mất mạng, ghi hồ sơ. PM thử phát hành V2 khi T1 còn chờ đồng bộ. | Phát hành bị chặn. T1 tải lại và đồng bộ theo V1, không cộng trùng, không chấp nhận thay revision bằng dữ liệu từ máy và không nhả tuyến sớm |
| 296 | TC-RG-46 | FR-37/40 | Sau khi đóng A, Reporter gửi phản ánh mới cùng vị trí | Mở phiếu mới riêng. Không tự mở lại A, không đếm thêm lỗi thật trước khi xác nhận |
| 297 | TC-RG-47 | FR-38 | Không có hình học tuyến hoặc phiên bản tuyến đổi sau lúc xem | Báo dữ liệu dự án cần cập nhật hoặc tính lại. Không yêu cầu Reporter chụp lại nếu lỗi ở tuyến |
| 298 | TC-RG-48 | FR-33/35 | m³ máy gửi không khớp số đo và công thức đã ghim | Giữ dữ liệu để PM đối soát, không âm thầm sửa kết quả, không tự giao sửa lần hai |
| 299 | TC-RG-49 | FR-19/45 | PM chọn B, đọc popup rồi bấm Hủy hoặc đóng popup | Hiện tên A, B và cảnh báo chỉ đổi một lần. Không có bước chọn tình trạng liên hệ hoặc nhập lý do. Không gửi lệnh chuyển, không mất lượt. Nếu A đã từ chối thì vẫn chờ PM chọn người, không khôi phục quyền A |
| 300 | TC-RG-50 | FR-19/44/45 | Hai bộ dữ liệu. A đang chờ nhận hoặc A từ chối lần đầu. PM xác nhận chuyển cho B trên cùng popup | Cả hai có 0/1 trước chuyển. Một lần xác nhận chuyển toàn gói trên cùng mã, B chờ nhận, 1/1. A từ chối không làm mất lượt, không dùng lệnh giao đầu để tránh tính lượt. Giữ lịch sử |
| 301 | TC-RG-51 | FR-19/35/45 | Chạy cho A và B khi khảo sát, đo, xác minh và sửa NORMAL. Thử nhận offline, nhận riêng một dòng NORMAL, phát lại lệnh nhận cũ, sau đó nhận online và mất phản hồi. B thử từ chối | Chặn ba cách nhận đầu. A được từ chối, B chỉ nhận. BE ghi một lần cho cả gói, PM không đổi được sau nhận. Máy tải lại đúng phân công, tải xong dữ liệu rồi làm offline, không bắt nhận lần nữa. Kiểm cả hai nút Mobile cũ, dữ liệu nhập hộ và hàng chờ từ bản cũ |
| 302 | TC-RG-52 | FR-19/45 | Sau chuyển, thử B → C, B → A, giao lại trực tiếp, xử lý tác động, giao riêng dòng. Thử chuyển sau khi A đã nhận nhưng chưa bắt đầu, đang làm, chờ đồng bộ, đang duyệt, đang xác minh lại, hoàn tất hoặc hủy | Chặn tất cả, kể cả còn 0/1 sau khi A nhận. Không tách gói, không đổi thời hạn, không phát thông báo thành công |
| 303 | TC-RG-53 | FR-19/44/45 | Cho A nhận cùng lúc PM chuyển, rồi thử hai phiên PM cùng chuyển. Mô phỏng mất phản hồi và lỗi giao dịch | Một lệnh thắng. A nhận trước thì vẫn 0/1 và khóa chuyển. Chuyển trước thì A mất quyền, B chờ nhận 1/1. Gửi lại đúng lệnh trả cùng kết quả. Lỗi trước khi ghi thì không mất lượt |
| 304 | TC-RG-54 | FR-35 | Máy cũ còn gói ký mang mã A chưa nhận. Sau chuyển thử gửi muộn, nhập hộ đã cấp quyền và worker gắn ảnh. Gửi kèm mục hợp lệ độc lập | Từ chối nguồn A. Không đổi tác giả, không đưa vào hàng duyệt. FE chỉ xác nhận từng mục có biên nhận hợp lệ kể cả khi HTTP 200 |
| 305 | TC-RG-55 | FR-30/35/36/45 | Một kết quả khảo sát đủ trong chuyến mở. Gói NORMAL mới 2/3, phát sinh D4 Fast Track đồng bộ đủ. Sau đó nộp đủ NORMAL, thử đổi người và trả một dòng sau kiểm | PM duyệt khảo sát và D4 ngay, chưa duyệt NORMAL. Sau nộp đủ chỉ mở duyệt từng lỗi NORMAL. Không đổi Crew, không thêm D4 vào gói. Giữ dòng đạt, chỉ làm lại dòng bị trả |

### 6.4. Unit Test v1.6.xlsx

- [ ] **Functions hàng 10–35.** Kiểm cột B–H. Hàng 14 liên quan giao việc, 15–20 Reporter, 21–25 Drone/AI, 26–29 đo và 30–34 sửa. Giữ “Pending mapping” nếu chưa có hàm thực tế. Không tự đặt tên class đã code.
- [ ] **Function14** có điều kiện hàng 17–19 và kỳ vọng 29–31 đối với GPS video. Giữ đúng quy tắc này. **Functions 36–38 và Function27–29** là nhóm video SRT/AI hiện có, không dùng làm test GPS Crew.
- [ ] Đề xuất các nhóm mới từ Function30 cho độ chính xác 60 m, khoảng cách đến tim tuyến, phân biệt A/B, hợp khoảng chặng, công thức m³, tính tổng không trùng, phân công duy nhất theo tuyến và theo gói, chọn phiên bản lúc giao và kiểm tập sáu mã, xác định điều kiện duyệt đủ đợt, giới hạn đầu cuối tuyến, A từ chối không mất lượt, chặn đổi sau nhận, B chỉ nhận, mở duyệt theo loại kết quả, tính tiến độ Report và đếm mã lỗi duy nhất. Các phép kiểm giao dịch đồng thời, mất mạng thật và phân quyền API phải có ca tích hợp hoặc E2E riêng.
- [ ] Sao chép cấu trúc sheet mẫu. Hàng 2 mã/tên, 4 liên kết, 5 đường dẫn test thực sau triển khai, 17 trở đi là input, 29 trở đi là output, 46 trạng thái sau chạy. Kiểm tương ứng cột F–T và tổng hàng 8. Không tự đánh P.
- [ ] **Statistics 11–39, subtotal 41.** Bổ sung dòng tham chiếu sheet mới trước tổng. Rà công thức tổng hiện chỉ đến 39. Rà liên kết cả Functions, Cover, Statistics và BE Validation, giữ nguồn cũ.

<a id="r6"></a>
## 7. RP6 v1.9 · Sửa Word trước, xuất lại PDF sau

**Lưu ý quan trọng.** Trang 17–18 ghi rõ bản Mobile được ghim trong tài liệu chưa có đường gọi cho một số chức năng như FIELD Discovery, locationReferences hoặc late claims và chưa kiểm APK. Giữ ghi chú này với phiên bản cũ. Trong lúc chưa sửa BE/Mobile, viết các bước dưới đây thành kịch bản mục tiêu gắn nhãn “Proposed workflow — pending implementation and client verification”. Chỉ chuyển sang hướng dẫn sử dụng thực tế sau khi có build chạy được.

| Mốc trên PDF 25 trang hiện có | Phải thay đổi |
|---|---|
| Tr. 1–4, mục 1, Tables 1–2 | Ghi phiên bản tài liệu, phạm vi bản chạy thật, phạm vi dự kiến và liên kết bằng chứng riêng. Không đổi SHA cấu hình bằng SHA đọc code rồi gọi đó là bản chạy UAT |
| Tr. 5–11, 2.1–2.3.2, Tables 3–6 | Giữ lệnh cài đặt đã kiểm. Chuẩn bị điện thoại có camera, vị trí, lưu cục bộ, bản đồ và quyền, dữ liệu tuyến, một chính sách, các tài khoản và dữ liệu mẫu mục 6.1. Bổ sung cách xác nhận đã tải trước khi ra vùng mất mạng. Không tự bịa biến môi trường |
| Tr. 12, 3.1 bước 3–4 | PM chọn tuyến, xem chặng và bề rộng, giao một nhiệm vụ. Operator mở tuyến hoặc đoạn trên bản đồ. Nêu kết quả là một mã với bốn chặng trong ví dụ |
| Tr. 12–13, 3.2 bước 1–5 | Thay “Include its capture location when available” bằng thao tác chụp tại đường, lấy vị trí mới và kiểm sai số. Supervisor xem khoảng cách đến tim tuyến, ngưỡng 60 m và giới hạn hai đầu, trả bổ sung hoặc điều phối. PM nhận kết quả mục 1.1. Reporter xem tiến độ từng lỗi |
| Tr. 13–16, 3.3 | Thêm trạng thái 1/4…4/4, GPS từng clip, phần đường thiếu và cách nộp lại một chặng. Giữ nguyên Figures 1–7 và chú thích FT95 theo lần chạy cũ. Không dùng ảnh AI làm minh chứng đã thử tuyến bốn chặng |
| Tr. 17–18, 3.4 bước 1–6 | Đổi tiêu đề thành “Field survey, measurement, Fast Track and NORMAL repair”. Tách thành bốn phần như kịch bản dưới đây. Sửa câu chỉ hướng dẫn area/length bằng cách thêm ví dụ ba số đo theo chính sách có hỗ trợ thể tích |
| Tr. 18–22, 4.1–4.4, Tables 7–10 | Hướng dẫn nhận biết hồ sơ chờ, biên nhận trùng, phiên bản khóa, dữ liệu cần bảo toàn khi đổi máy. Giữ bằng chứng vận hành và benchmark AI theo nguồn. Tách FT95 là mã mô hình khỏi cách viết tắt Fast Track |
| Tr. 22–25, mục 5, Table 11 và 5.1 | Bổ sung các triệu chứng bên dưới, cách người dùng tự xử lý, điều phải lưu để hỗ trợ. Giữ hướng dẫn upload hiện có. Sau xuất PDF kiểm tra lại số trang, mục lục, link và ảnh |

### 7.1. Kịch bản thao tác đề nghị cho 3.4

**3.4.1 PM và Crew chuẩn bị chuyến**

1. PM chọn dự án và tuyến. Bấm **Tạo nhiệm vụ**. Nếu chưa có chính sách, hệ thống báo “Cần phải có chính sách Fast Track trước khi tạo nhiệm vụ” và chuyển tới màn thiết lập. Nếu thiếu một phần, xem danh sách loại còn thiếu, thiết lập và phát hành đầy đủ, rồi quay về kiểm tra lại. Không tạo nhiệm vụ tạm. Khi giao thành công, kiểm tra phiên bản đã gắn. Muốn đổi quy tắc cho lần giao tiếp theo, tạo và phát hành bản mới.
2. PM chọn **Giao đo** từ danh sách lỗi hoặc **Khảo sát toàn tuyến bảo hành** khi chưa rõ có lỗi hay không. Chọn một Crew. Nếu đã có nhiệm vụ khảo sát trên tuyến thì mở nhiệm vụ đó, không giao thêm chuyến song song. Khi gói NORMAL trên tuyến chưa xong, chờ Supervisor xác nhận hoàn tất rồi mới giao khảo sát hoặc đo. Không cần tạo lệnh sửa Fast Track. Đính kèm ảnh và vị trí gốc nếu có.
3. Lần đầu có thể nhận hoặc từ chối. Người thay thế chỉ nhận. Mọi nhiệm vụ Crew bắt buộc nhận online. Với NORMAL chỉ nhận một lần cho cả gói. Chờ hệ thống xác nhận và tải đúng bản tuyến trước khi đi offline. Xem trạng thái tải, phiên bản và phạm vi áp dụng. Nếu tải thiếu, bấm tải lại đúng bộ đã xác nhận. Chưa mở thao tác hiện trường offline, không nhận lần hai. Khi đi khảo sát không thấy lỗi, chọn “Kết thúc chuyến, không phát hiện lỗi”. Nếu xác minh một Case cụ thể, ghi riêng kết quả tại điểm đó.

**3.4.2 Crew đo và xử lý tại hiện trường**

1. Mở A, so ảnh và vòng 60 m. Nếu phát hiện B khi đang khảo sát, đo hay sửa, chỉ ghi nhận B cách tim tuyến tối đa 60 m và trong hai đầu tuyến. Ngoài tuyến thì bỏ qua. Trong tuyến bấm **Báo lỗi mới**, chụp ảnh, lấy điểm gốc và nhập số đo cho B. Không thay tọa độ hoặc số đo của A.
2. Nhập đúng đơn vị, xem đại lượng theo loại, điều kiện và lý do. Nếu không đạt, lưu gửi PM, không sửa ngay. Nếu đạt, kiểm tra hạn được phép sửa trên máy, chụp ảnh trước có GPS, kiểm tra hướng dẫn rồi bắt đầu sửa. Không còn trần 24 giờ. Crew được sửa trong thời hạn nhiệm vụ, policy đã pin và bảo hành còn hiệu lực. Hết một trong ba thì giữ hồ sơ đã làm và không bắt đầu sửa nhanh mới. Không gửi yêu cầu duyệt từng lỗi lên mạng.
3. Bấm **Hoàn thành**, mở màn xác nhận, chụp ít nhất 3 ảnh sau và xác nhận đúng mã. Thiếu ảnh sau thì lưu dở. Khi offline xem “Đã sửa · Chờ đồng bộ”. Trở lại A đúng bước nếu vừa xử lý B.
4. Có mạng thì gửi hồ sơ. Mỗi lỗi đã được tiếp nhận có biên nhận riêng. Nếu chưa thấy phản hồi, kiểm tra hồ sơ cũ và gửi lại cùng mã. Không tạo B lần nữa. PM xem tổng khối lượng đã đồng bộ và mở từng dòng để đối chiếu. Khối lượng cộng dồn không ảnh hưởng kết quả xét lỗi tiếp theo. Khảo sát và Fast Track mở duyệt từng dòng đã đủ ngay khi đồng bộ, kể cả chuyến chưa đóng.

**3.4.3 PM hậu kiểm, Supervisor xem kế hoạch**

1. PM kiểm ngay từng dòng khảo sát hoặc Fast Track đã đủ. Nếu bộ ảnh đã chốt không đủ rõ thì xác minh lại theo điểm, giữ nguyên ảnh gốc. Nếu chất lượng thi công Fast Track không đạt thì chuyển chính lỗi ấy sang NORMAL và giữ lịch sử. Nếu đạt thì ghi nhận hoàn tất và cho Supervisor xem.
2. PM lập đợt gồm các lỗi NORMAL còn lại sau đo. Nhập phương án từng dòng, vị trí, hình, khối lượng và checklist. Kiểm lại danh sách trước khi trình.
3. Supervisor mở bản đồ, chọn từng lỗi xem ảnh và phương án. Trả bất kỳ dòng nào thì toàn đợt quay về PM. PM sửa phần bị nêu, kiểm lại và trình đủ danh sách mới. Không giao thi công một phần khi chờ.
4. Sau duyệt toàn đợt, PM kiểm đủ bộ chính sách, đã kết thúc khảo sát hoặc đo và tất cả lỗi đều thi công được. PM chọn một Crew thực hiện toàn bộ gói trên đoạn đường, không chọn riêng từng dòng. Crew nhận cả gói khi có mạng, tải danh sách lỗi, ảnh và phương án. Sau đó Crew có thể làm offline, thực hiện và nộp ảnh theo từng mã. Khi toàn gói đã nộp đủ, PM kiểm từng dòng. Chỉ làm lại dòng chưa đạt. Supervisor xác nhận hoàn tất NORMAL sau khi đạt. Lúc này hệ thống mới mở tuyến cho chuyến Crew kế tiếp. Lưu mã đợt, phiên bản, mã lỗi, biên nhận và kết quả. Không yêu cầu Supervisor xác nhận lại các dòng Fast Track.
5. Với NORMAL, mở đúng lỗi rồi chụp ảnh sau. Mobile đo từ ảnh tới lỗi gốc. Đến 60 m thì nộp bình thường, trên 60 m đến 120 m thì xem cảnh báo và nộp. Trên 120 m thì giữ nháp, kiểm lại ảnh tham chiếu, lấy lại vị trí ngay tại lỗi và chụp bổ sung. Xem [mục 2.1](#gps-proof). Không đi sang chỗ khác để đổi kết quả GPS.

**3.4.4 PM chuyển toàn nhiệm vụ trước khi Crew nhận**

1. Mở nhiệm vụ khi A còn chờ nhận hoặc vừa từ chối lần đầu, còn 0/1. Nếu A đã nhận thì không chuyển, kể cả đang mất mạng. Chọn **Chuyển nhân sự thực hiện**, chọn B và kiểm tra tên hai người trên một popup.
2. Sau khi đã liên hệ A và thống nhất với B, bấm **Xác nhận chuyển** để chuyển ngay toàn nhiệm vụ. Không cần thao tác nào khác từ PM. Kiểm tra tên B và thông báo đã dùng 1/1 lượt. Nếu mất phản hồi, tải lại thông tin phân công trước khi thử lại.
3. B chỉ thấy **Nhận nhiệm vụ**. Sau khi nhận, tải tuyến và chính sách áp dụng, tạo hồ sơ mới cho toàn gói. Không cần xác nhận điện thoại lần thứ hai.
4. A mất quyền với nhiệm vụ. Ứng dụng của A tải lại quyền khi có mạng và dừng gửi dữ liệu cũ. Nếu A đã nhận trước lúc PM xác nhận thì nhiệm vụ vẫn thuộc A, PM tải lại để xem lý do bị chặn.

### 7.2. Hàng bổ sung cho Troubleshooting

| Triệu chứng | Cách xử lý và bằng chứng cần giữ |
|---|---|
| Chụp được nhưng chưa gửi được | Xem sai số và thời điểm lấy điểm. Lấy lại tại chỗ, không di chuyển để ép điểm vào vòng. Giữ ảnh và mã nháp |
| Supervisor không chuyển được | Phân biệt sai số máy >60 m, cách tim tuyến >60 m, vượt đầu hoặc cuối và thiếu dữ liệu tuyến. Chọn đúng dự án hoặc yêu cầu đúng người bổ sung |
| PM không kết luận được sau khảo sát | Mở Case, kiểm mã chuyến, lần giao, bằng chứng và trạng thái đồng bộ. Không đổi phương thức để bỏ qua lỗi |
| Tải được 4/4 video nhưng chưa xong | Xem clip chưa đạt GPS và khoảng hoặc dải chưa phủ. Nộp lại đúng phần thiếu |
| Không có nút sửa ngay | Kiểm tra hành lang 60 m và hai đầu tuyến. Ngoài tuyến thì bỏ qua. Trong tuyến, kiểm tra phiên bản, quyền, số đo, loại lỗi và điều kiện dừng. Không đạt chính sách thì chỉ ghi nhận gửi PM |
| Đã sửa, PM chưa nhìn thấy | Xem hàng chờ từng lỗi, ảnh bắt buộc và biên nhận. Giữ bản tại máy đến khi máy chủ xác nhận |
| Nút Nộp ảnh NORMAL bị khóa | Kiểm tra mốc gốc, độ chính xác và số mét. Nếu vượt 120 m, giữ ảnh nháp và chụp bổ sung tại đúng lỗi khi có vị trí tốt. Không đổi mã lỗi, không dùng vị trí lúc đồng bộ. Nếu thiếu dữ liệu gốc, báo PM kiểm tra |
| Crew thấy V1 trong khi PM đang thấy V2 | Đối chiếu mã nhiệm vụ và thời điểm giao đầu. Việc giao khi V1 còn hiệu lực tiếp tục dùng V1. Nếu tải sai, tải lại theo nhiệm vụ, giữ nguyên hồ sơ đã lưu |
| Không giao thêm chuyến khảo sát được | Mở chuyến đang hoạt động trên tuyến. Kiểm tra mã chuyến và Crew phụ trách trước khi giao lại hoặc kết thúc |
| Không đổi được người thực hiện | Chỉ chuyển toàn gói khi A chờ nhận hoặc đã từ chối lần đầu, chưa từng nhận và còn 0/1 lượt. Sau nhận không đổi dù mất mạng |
| A thấy dữ liệu bị từ chối sau đổi người | Kiểm tra mã phân công, thời điểm chuyển và kết quả từng mục. Dừng gửi lại hồ sơ của A. Không nhập hộ để đổi nguồn |
| B chưa nộp được | Kiểm tra B đã nhận đúng phân công, tải chính sách và bắt đầu hợp lệ. Nếu gói chứa dữ liệu A, không dùng gói đó thay bằng chứng B |
| Mất kết nối ngay sau khi chuyển | Tải lại cùng nhiệm vụ và kiểm tra phân công hiện hành. B tiếp tục nhận và tải dữ liệu khi có mạng. Không đổi lần hai |
| Không duyệt được kết quả | Với NORMAL xem phần còn thiếu và biên nhận nộp toàn gói. Với khảo sát và Fast Track xem hồ sơ riêng của dòng đó. Không phải chờ kết thúc chuyến |
| Số m³ trên Web thấp hơn số Crew ghi nhận | So biên nhận từng lỗi và thời điểm đồng bộ, kiểm bộ lọc trạng thái và đơn vị. Không tạo hồ sơ mới để bù phần chưa gửi |
| B được đánh dấu đạt nhưng chưa giao được | Xem toàn bộ đợt và dòng bị trả. PM trình lại đủ phiên bản. Không tách B để bỏ qua quyết định |

<a id="r7"></a>
## 8. RP7 v1.1 và tài liệu kèm theo

**RP7 là bản ghép có các đoạn lặp lại.** Trong bản đang có, Consolidation baseline ghi ngày 09/12, khớp các số phiên bản RP1–6 của thư mục. Nội dung cũ lặp lại ở CON-05, UI-14 và 3.4 của chương VII. Khi đồng bộ, tìm theo tên mục thay vì số trang của file con. Khi ghép lại, đối chiếu BR-41–45, hình 6a2, SD18/19/21/25, TC-RG-36 và 49–55 với mục 3.4.4. Tách chuyển nhân sự khỏi chuyển dữ liệu đã ký.

| Vị trí | Thao tác |
|---|---|
| Abstract, Definitions, Consolidation baseline, Record of Changes | Ghi riêng mục tiêu và kết quả. Giữ ngày và nguồn cũ trong lịch sử. Chỉ đổi liên kết, ngày và tên bản thực sự ghép. Bổ sung định nghĩa Fast Track, NORMAL, độ phủ và sai số |
| I, II, III | Ghép RP1, RP2, RP3 sau duyệt. So WF-02 có Supervisor, CON-05, quyền yêu cầu bổ sung, trình tự đo, heatmap và ma trận mới |
| IV Research Component | Không đổi RQ, tập đánh giá hay kết quả FT95 vì nghiệp vụ đổi. Nếu nói đến cách đưa AI vào hệ thống, nhấn mạnh khung chờ PM xác nhận |
| V Software Design Description | Ghép RP4. Tìm `meeting or access point`, `SD16`, `SD17`, `SD18`, `UI-16` và các số lượng FR/UC/UI cũ. Xác nhận hình và caption đúng phiên bản |
| VI Software Testing Documentation | Ghép lại RP5 cùng liên kết hai Excel. Giữ 23/23 và 4.281/4.282 trong đoạn ghi rõ mốc cũ. Tách thiết kế Pending khỏi kết quả đã chạy |
| VII Release Package & User Guides | Ghép bản RP6 mới. Mục 6 Defense Rehearsal là phần riêng của RP7, cần sửa thêm kịch bản A/B/C, không để mất khi ghép |
| VIII.1–5 và References | Đối chiếu OBJ với minh chứng. Giữ trạng thái nghiệm thu đang chờ nếu thiếu UAT. Cập nhật giới hạn, nguồn hỗ trợ AI, đóng góp thực tế và biên bản có thật. Không tạo chữ ký hoặc người duyệt giả |

### 8.1. Hai bộ slide và ba tài liệu tham chiếu

- [ ] **FA26SE219-SEP490-slide.pptx**, 33 slide tính cả phụ lục. Slide 4–7 sửa vai trò và luồng theo tuyến. Slide 8 giữ phân biệt trạng thái GPS với AI. Slide 9–11 thể hiện phần Mobile xử lý offline và UI. Slide 12 thêm điều phối, 13–16 rà mô hình, nguồn, phiên bản và trace. Slide 17–21 giữ nghiên cứu theo lần chạy. Slide 22–26 chuyển demo sang bốn chặng, Reporter bổ sung và A/B/C. Slide 27–29 tách CI cũ và bằng chứng mới. Slide 30 còn chữ “REPLACE WITH FIELD PHOTO”, thay bằng ảnh được phép sử dụng nếu nộp. Slide 31–33 cập nhật hình, BR và nguồn sau duyệt.
- [ ] **HoangHaiWarrantySystem_Review2.pptx**, 22 slide ngày 03/11. Giữ như bản lịch sử. Nếu tái sử dụng thì tạo bản mới, rà 3–4, 7–15 về luồng, lớp và dữ liệu, 16 và 18–22 về quyền và offline. Slide 21 còn mô tả `CONDITIONAL_FT`. Không dùng con số độ mở nứt xuất hiện ở slide 20 làm ngưỡng thể tích của mọi loại lỗi.
- [ ] **Phieu_FA26SE219_v1.2.docx** là nguồn đã duyệt. Giữ nguyên. Đoạn MVP và Final extended scope trong phần mô tả phạm vi phân biệt NORMAL với Fast Track, batching và offline nâng cao. Đoạn Fast Track đã giao PM công bố, đánh giá và xác nhận, Supervisor nhận thông tin. Đưa thay đổi sang RP1 mục 10 để đối soát.
- [ ] **RoadGuard_Contractor_Warranty_Inspection_phuonglhk.docx** dùng đối chiếu lịch sử. Tìm “Human-in-the-Loop Defect Verification”, “Community Incident Reporting Channel”, “Repair Batching and Narrative Method Formulation”, “Before-and-After Evidence Management”. Không sao chép cách gom theo khoảng cách thành quy tắc tự hợp nhất lỗi.
- [ ] **Figma Link.docx** chứa [liên kết prototype](https://www.figma.com/design/hBIMd6FsSFeUlukD6IAg0Z/Hoang-Hai?node-id=0-1&t=k8s9WopRpJN7qaEK-1). Giữ file dẫn nguồn. Khi thiết kế, đối chiếu từng UI theo mục 4.6 và gắn liên kết tới đúng frame. Lần rà này chỉ đọc liên kết trong file, chưa xác nhận prototype trực tuyến.

<a id="done"></a>
## 9. Quyết định chung và đối chiếu trước khi triển khai

### 9.1. Quy tắc cần áp dụng nhất quán

| Nội dung | Quy tắc áp dụng hoặc đề xuất | Mục liên quan |
|---|---|---|
| GPS hoàn công NORMAL · Đã chốt | Mobile phải kiểm tra trước khi cho nộp. Ảnh giữ đúng mã lỗi và lần thi công. Không tự tạo lỗi mới. Fast Track chỉ yêu cầu GPS ảnh trước | BR-27, BR-46, FR-25, UI-18, SD13, TC-RG-43 |
| Điều phối Reporter · TARGET_CONFIRMED | Chặn ngoài 60 m từ tim tuyến hoặc vượt hai đầu. Chọn dự án khác hoặc gửi yêu cầu bổ sung ngay trên báo cáo gốc | BR-26, FR-38, TC-RG-07…09 |
| Phạm vi nộp NORMAL · TARGET_CONFIRMED | ≤60 m cho nộp, trên 60 m đến 120 m cho nộp kèm cảnh báo, trên 120 m giữ nháp và chặn nộp. Đo từ lỗi gốc. Xem [bảng xử lý](#gps-proof) | BR-46, FR-25, SD13, TC-RG-43 |
| Phiên bản chính sách · Đã chốt | Một chính sách cho dự án, đủ sáu nhãn trước tạo và giao. Giao đầu gắn bản hiện hành. Chuyển người, nhận trễ, offline và đồng bộ đều giữ nguyên. Cho phép PM phát hành bản tiếp theo | BR-30, UC-27, FR-32, ADR-04, TC-RG-23/24/45 |
| Phân công và phạm vi · Đã chốt | Một chuyến khảo sát toàn tuyến, một Crew. Phát hiện mới cách tim tuyến ≤60 m, giới hạn giữa hai đầu. Ngoài tuyến bỏ qua. Một Crew cho nguyên gói NORMAL. Trên cùng tuyến, không giao khảo sát hoặc đo chồng với gói NORMAL theo cả hai chiều. NORMAL giữ tuyến đến xác nhận hoàn tất của Supervisor | BR-39/40/45, FR-30/31/44/45, TC-RG-18/30/42 |
| Fast Track · Đã chốt | Mobile xét từng lỗi độc lập. Cho sửa trong hạn nhiệm vụ, chính sách và bảo hành, bỏ trần 24 giờ. Sau đồng bộ PM giám sát tổng khối lượng. Không chia hạn mức theo máy, không đặt trần cộng dồn làm điều kiện sửa | BR-37, FR-33/35/43, TC-RG-29/34 |
| Chuyển nhân sự · Đã chốt | Chỉ A chờ nhận hoặc đã từ chối lần đầu. PM xác nhận liên hệ và chuyển toàn nhiệm vụ bằng một popup. Tính lượt theo lịch sử cùng nhiệm vụ, kể cả khi A từ chối. Chuyển thành công mới dùng 1/1. B chỉ được nhận. Đã nhận thì không chuyển. Từ chối mọi dữ liệu do phân công A gửi sau chuyển | BR-41–43, FR-19/35/44/45, SD18/19/21/25, TC-RG-36 và 49–55 |
| Nhận việc · TARGET_CONFIRMED | Mọi nhiệm vụ Crew đều nhận online. Một Crew nhận toàn gói NORMAL. Không nhận offline, không xếp lệnh chờ. Có thể làm offline sau khi nhận và tải đủ dữ liệu | BR-42, FR-19/35/45, UI-16, SD25, TC-RG-51/53 |
| Duyệt · Đã chốt | PM duyệt khảo sát và Fast Track ngay từng dòng đồng bộ đủ. Chỉ thi công NORMAL phải hoàn thành và nộp đủ gói trước khi PM duyệt từng lỗi. Supervisor trả một lỗi ở khâu kế hoạch thì trả cả phiên bản NORMAL | BR-34/35/44, FR-21/25/36/41/45, TC-RG-18/37/39/42/55 |

Kết quả xác minh tự về đúng Case để PM kết luận theo mục 1.1. Ngưỡng kỹ thuật từng loại lỗi lấy từ chính sách PM duyệt. Không dùng số trong ví dụ làm chính sách thật. Xem [mục 1.3](#handover) về gói chuyển người và [mục 10](#parallel) về các điểm cần thống nhất kỹ thuật.

### 9.2. Đường kiểm tra cuối cùng

| Nội dung | RP3 | RP4 | RP5 theo mã TC-RG | RP6 |
|---|---|---|---|---|
| Bốn chặng, không điểm tiếp cận | FR-05, 13–15, 42 | SD01, 26–28 | 01–04 | 3.1, 3.3 |
| Chất lượng GPS, điều phối và bổ sung | FR-06, 08, 09, 38 | ADR-03, SD08 | 05–10, 47 | 3.2 |
| Kết luận Case sau xác minh | FR-39 | SD09, 11, 24, 29 | 11–13 | 3.2, 3.4 |
| Nguồn, heatmap, tiến độ | FR-07, 17, 29, 37, 40 | 10B/D, SD07, 24 | 14–16, 46 | 3.2–3.4 |
| Khảo sát và B mới | FR-29–31, 44 | SD10, 11, 21 | 17–22, 30, 55 | 3.4.1–2 |
| Chính sách, công thức, đồng bộ và tổng khối lượng | FR-32–35, 43 | SD16, 18, 19, 22 | 23–29, 31–36, 45, 48 | 3.4.1–2, 4 |
| Hậu kiểm và đợt NORMAL | FR-22–26, 36, 41, 45 | SD12–15, 17, 20, 25 | 37–44, 55 | 3.4.3 |
| Đổi Crew trước nhận hoặc sau từ chối lần đầu | BR-41–43, FR-19, 35, 44, 45 | SD18, 19, 21, 25 | 36, 49–55 | 3.4.4, 5 |

**Trình tự làm tài liệu**

1. [ ] Ghi nhận thay đổi phạm vi tại RP1, cập nhật rủi ro và cổng duyệt trong RP2.
2. [ ] Đồng bộ RP3 với các quyết định ở mục 9.1. Cập nhật cả câu, bảng, hình, quyền, ca ngoại lệ và link nguồn.
3. [ ] Hoàn chỉnh thiết kế mục tiêu RP4, kiểm tra vòng đời và quyền trên Web/Mobile theo RP3.
4. [ ] Viết RP5 và hai bảng Excel ở trạng thái dự kiến. Viết RP6 dạng kịch bản đích. Đọc chéo theo từng hàng trong bảng trên.
5. [ ] RP7 và slide chỉ ghép nội dung đã duyệt, giữ nguyên kết quả lịch sử. Có thể chia việc Docs, BE, Web và Mobile theo mục 10 khi thống nhất phạm vi và hợp đồng từng luồng. Việc rà này chưa triển khai tính năng.
6. [ ] Sau khi triển khai mới chạy lại test, cập nhật minh chứng, số liệu và ảnh thật. Kiểm lại bản ghép, xuất PDF và đối chiếu số trang, caption, đường nối, font, mục lục và quyền mở link trước khi nộp.

**Giới hạn của lần rà** · Đối chiếu nội dung văn bản, bảng, công thức lưu trong workbook, caption, phần chữ trên slide và PDF trong thư mục. Chưa kiểm hình trực tiếp trên Draw.io, chưa sửa hoặc chạy thử prototype, chưa có UAT cho quy trình mới. Danh sách hình là chỉ dẫn cần rà và vẽ lại theo logic mới, không phải chứng nhận từng đường nối hiện tại đã sai.

<a id="parallel"></a>
## 10. Bàn giao chung cho người viết báo cáo, BE, Web và Mobile

**Dùng mục này khi chia việc.** Đọc thêm [mục 11](#readiness) về thứ tự giao việc và thời hạn Fast Track. Đọc mục 1.3 trước khi làm chuyển Crew, mục 2 trước khi làm vị trí và bảng 9.2 để tra các ca RP5. Trong phần này Crew A/B là người thực hiện, D1/D2 là hai lỗi. Những tên trường, mã mẫu và cách tổ chức giao dịch bên dưới là **PROPOSED**. Không coi tên trường đề xuất là API đã có.

### 10.1. Mốc đối chiếu và những chỗ dễ hiểu nhầm

Rà ngày 13/12/2026. Đã kiểm lại mã của các luồng liên quan trên [BE develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/355e70daf2a347d752fe239c65403ea6c8379d02) `355e70da`, [Web main](https://github.com/tungnvse182691/FE_Drone_Web/tree/39f8ec87b46c5bc1cb57cdd693445879765c8f21) `39f8ec8` và [Mobile main](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/594e10e52e806d50657bc3deab976d3718fdb7bc) `594e10e`. Dùng main của hai ứng dụng làm mốc đọc vì đây là nhánh mặc định. Bản Mobile trong RP6 là mốc cũ. Không suy ra bản nào đang triển khai từ SHA này.

| Phát hiện từ mã hiện tại · CURRENT_VERIFIED | Việc cần thống nhất trước khi ghép ứng dụng |
|---|---|
| [Web yêu cầu reason và kiểm chế độ đo](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/field-tasks/FieldTaskReadDetails.tsx#L167-L195), [service kiểm reason](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/api/services/fieldTaskActions.ts#L38-L64). BE còn đường xử lý tác động vị trí đòi thông tin bàn giao khi đã bắt đầu. | Một popup duy nhất. Tự điền lý do của lệnh chuyển, giữ nguyên quy tắc cho lệnh hủy. Chặn cả lệnh trực tiếp và xử lý tác động sau khi nhận. Khi A từ chối phải tra lịch sử dù không còn phân công hiện hành. Giao B vẫn tính 1/1. |
| [Mobile hiện có cả accept và reject cho NewAssigned](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/app/%28crew%29/wo-detail.tsx#L188-L197). BE cũng có lệnh reject. | B đã đồng ý với PM trước khi chuyển. Phân công thay thế chỉ có “Nhận nhiệm vụ”. BE trả quyền thao tác theo phân công và chặn từ chối ở phân công thay thế. A có quyền từ chối lần đầu, B chỉ được nhận. Không dùng riêng trạng thái NewAssigned để phân biệt. |
| [Mobile có thể xếp lệnh nhận rồi bắt đầu offline](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewOfflineField.ts#L59-L85), [Fast Track cũng có bước nhận](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewFastTrackP1Contract.ts#L156). [BE ghi nguồn FIELD_ACCEPT](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L66-L74). | Mọi nhiệm vụ Crew phải nhận khi có mạng, gồm cả đo và khảo sát độc lập. Bỏ khả năng dùng lệnh nhận đang xếp hàng để cấp quyền bắt đầu. Dùng lại xác nhận của BE khi mất phản hồi. Làm việc offline sau nhận vẫn được giữ. |
| [Mobile đã có xử lý mất quyền](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewAssignmentAuthority.ts#L6-L33) và [kiểm biên nhận](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewFastTrackP1Closeout.ts#L20-L27). | Tái sử dụng cho ảnh, số đo, phát hiện, hồ sơ hoàn thành, gửi trễ và nhập hộ. Phân biệt mất quyền vĩnh viễn, xung đột cần tải mới và mất mạng có thể gửi lại. |
| [Duyệt hàng loạt trên Web](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28sup%29/proposal-approval/useProposalApprovalState.ts#L205-L251) đang gọi duyệt từng dòng trong vòng lặp. [RepairPackage](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPackage.cs#L10-L29) gắn một lỗi. | Phải có quyết định cho cả phiên bản đợt. Xem và nhận xét từng dòng không cấp quyền giao. Không dùng vòng lặp cũ để giả lập quyết định chung. |
| [Mobile tìm việc sửa con của phát hiện mới](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewFieldDiscovery.ts#L155-L175). [BE chuẩn bị Fast Track](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FastTrackPreparation.cs#L15-L46) còn cần hạng mục phù hợp. | Cho đo và xét tại máy trước khi có mã hạng mục sửa. BE phải nhận được một lỗi mới đã xử lý trọn vẹn, không tạo việc chờ sửa lại. |
| [BE đang so từ 100 m trở lên](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldLocationComparison.cs#L15-L22). [Mobile có thể lưu accuracyMeters rỗng](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewEvidenceCoordinates.ts#L17-L26). | Cho giữ nháp. Chỉ dùng điểm đủ chất lượng làm mốc. Xét riêng vị trí lỗi Crew so với tim tuyến và hai đầu tuyến. Ảnh NORMAL trên 60 m đến 120 m được gửi kèm cảnh báo. Trên 120 m khóa nộp ở Mobile và kiểm lại trên BE. Không thay quy tắc gợi ý trùng 100 m, GPS video hoặc phép đo riêng từ vị trí Reporter đến tim tuyến. |
| [Mobile chỉ đường bằng accessPoint](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/app/%28drone%29/request-detail.tsx#L130-L139). [BE xét chiều dài phạm vi](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Surveys/SurveyScopePolicy.cs#L61-L106). | Bỏ điểm hẹn khỏi chi tiết, bản đồ, từ chối, gói công việc và dữ liệu lưu offline. Dẫn đường đến hình học đoạn được giao hoặc tuyến dự án. Đánh giá độ phủ theo khoảng và dải từng chặng. |
| [Web kiểm Supervisor khi điều phối](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/api/services/routingMapService.ts#L180-L192). [BE kết luận Case](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs#L158-L164) còn chặn FIELD và DRONE khi nguồn chưa sẵn sàng. | Kiểm tra tim tuyến trên BE ngay lúc ghi. Lưu liên hệ giữa hồ sơ và từng điểm cần xác minh. Trả kết quả đúng lần giao, mở kết luận cho PM khi đủ dữ liệu, không đổi phương thức để lách kiểm tra. |

**Chú ý phiên bản** · Chênh lệch giữa nhánh phân tích `anh` tại `add85b31` và BE `355e70da` gồm 19 tệp về xác minh tải lên, cấu hình kiểm thử và tài liệu liên quan. [Ghi chú của BE](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/deploy/fe-handoff/HANDOVER-UPLOAD-VERIFICATION-LATENCY.md) mô tả cơ chế đánh thức worker. `202` chỉ xác nhận yêu cầu tải lên đã được ghi. Không dùng nó để đánh dấu hồ sơ của Crew, clip hoặc bằng chứng đã được nghiệp vụ chấp nhận. Chưa có đo tốc độ thực tế trên điện thoại trong lần rà này.

### 10.2. Chia việc đồng thời theo luồng

Các mục RP3/4 bên dưới là thay đổi mục tiêu. Danh sách đường dẫn Web tính từ `src`, Mobile tính từ thư mục gốc ứng dụng. Tên tệp chỉ nơi cần đọc hoặc sửa, không quy định phải tạo thêm màn hình. Mỗi hàng dùng cùng một bộ dữ liệu mẫu cho mock, kiểm thử API và demo. RP1 và RP2 theo mục 3, RP7 chỉ ghép nội dung đã duyệt.

| Luồng và tài liệu | BE chịu trách nhiệm | Web cho PM hoặc Supervisor | Mobile và tiêu chí ghép |
|---|---|---|---|
| Drone · FR-05, 13–15, 42 · SD01, 26–28 | Một nhiệm vụ gồm chặng, đoạn, dải, phiên bản tuyến. Tách tính hợp lệ của video, độ phủ và AI. Thay clip phải bỏ phần phủ của bản cũ rồi tính lại. | `CreateSurvey.tsx`, `SurveyRequests.tsx` và `surveyCreateCommands.ts`. Hiện phần đã phủ và còn thiếu, không bắt nhập điểm tiếp cận. | `app/(drone)/request-detail.tsx`, `request-decline.tsx`, `work-package.tsx`, `survey-map.tsx`, `upload.tsx`. Một lần nhận việc, bốn chặng cho ví dụ 10 km. GPS đứt ở chặng 3 thì chỉ gửi lại chặng 3. TC 01–04. |
| Reporter · FR-06, 08, 09, 38–40 · SD08, 09, 11, 29 | Gắn đúng báo cáo, hồ sơ, tuyến, lần giao và điểm cần xác minh. Kiểm hai đầu tuyến và khoảng cách ≤60 m khi điều phối hoặc bổ sung. Kết luận có lỗi, không có hoặc chưa đủ bằng chứng phải phân biệt được. | `ReportRoutingPanel.tsx`, `routingMapService.ts`. Supervisor xem dự án, số mét, lý do, chọn lại hoặc yêu cầu bổ sung. PM xem kết quả về đúng hồ sơ. | `app/(reporter)/capture.tsx`, `report.tsx`, `report-supplement.tsx`, `report-detail.tsx`. Mở đúng R17 khi bổ sung. Hiện 1/2 khi D1 đã xong, D2 còn mở. TC 05–13, 16, 47. |
| Kho theo tuyến, AI, nguồn và heatmap · FR-17, 29, 37, 40 · SD07, 24 | Giữ từng nguồn. Cho nhóm để giao đo, tách lại theo bằng chứng, giữ lịch sử liên hệ và người quyết định. Chỉ đếm mã lỗi đã xác nhận. | `AIReviewInbox.tsx`, `DroneMissionAIReview.tsx`, `RoutingMapView.tsx`. Tách khung hình chờ PM, điểm cần đo, lỗi thật và mức độ tập trung. | Crew mở điểm được giao và có thể báo thêm D2, không tự liên kết nguồn. Hai Reporter + một khung hình + một phát hiện cùng D1 cho một điểm đếm. Tách D2 có thật mới tăng đếm. TC 14–16, 46. |
| Khảo sát, đo và phát hiện · FR-18–21, 29–31, 44 · SD10, 11, 21 | Kiểm đủ bộ chính sách trước khi tạo và giao. Một chuyến toàn tuyến, tối đa một phân công hiệu lực. Kiểm xung đột với gói NORMAL khi giao theo cả hai chiều. Kiểm khoảng cách đến tim tuyến ≤60 m và giới hạn hai đầu. Khóa đồng thời theo tuyến, không dựa vào tên đường hay phiên bản bản đồ. Trả kết quả từng điểm về Case theo liên hệ lưu lúc giao. | `FieldTasks.tsx`, `AssignCrew.tsx`. Cho chọn điểm có sẵn hoặc chuyến trống. Nếu trùng, mở chuyến hiện có. | `app/(crew)/tasks.tsx`, `field-discovery.tsx`, `field-review.tsx`. Một mốc gốc, nhiều ảnh. D2 ngoài tuyến bỏ qua. D2 trong tuyến lưu rồi trở lại D1. PM duyệt từng dòng đã đồng bộ đủ. Chuyến khảo sát độc lập 0 lỗi không đóng R17. TC 11–13, 17–22, 30. |
| Chính sách, đo offline và hậu kiểm · FR-32–36, 43 · SD16, 18, 19, 22 | PM thiết lập và phát hành đủ mọi loại trước khi tạo và giao việc Crew. Gắn phiên bản lúc giao lần đầu, tính hạn theo nhiệm vụ, chính sách và bảo hành, bỏ trần sửa 24 giờ. Kiểm khối lượng khi đồng bộ. Bảo đảm nhận riêng từng kết quả, chống gửi trùng. | `FastTrackDispatch.tsx`, `fastTrackPolicyRules.ts`, `fastTrackService.ts`. Chặn và dẫn tới màn thiết lập nếu thiếu bất kỳ loại nào. Tách quản lý chính sách, lịch sử áp dụng từng bản, hậu kiểm và tổng m³. Bỏ bước PM chỉ định Fast Track trước đo. | `wo-detail.tsx`, `field-discovery.tsx`, `complete.tsx`, `crewFieldDiscovery.ts`, `crewFastTrackP1.ts`. Lưu hạn được phép sửa theo nhiệm vụ, chính sách và bảo hành. Lưu chính sách, đơn vị, số đo, kết quả và ảnh tại máy. D2 đã sửa sinh một hồ sơ. PM duyệt ngay khi dòng đồng bộ đủ. TC 23–29, 31–38, 45, 48. |
| Kế hoạch NORMAL · FR-22–26, 36, 41, 45 · SD12–15, 17, 20, 25 | Giữ tuyến đến xác nhận cuối của Supervisor. Chốt nguyên phiên bản và giao toàn gói. Kiểm lại tất cả API giao từng dòng. Lưu phương án theo lỗi, không để quyết định phiên bản trước mở bản mới. | `RepairProposals.tsx`, `ProposalApprovalDetail.tsx`, `useProposalApprovalState.ts`. Supervisor xem bản đồ, ảnh và phương án. Trả một dòng thì trả cả bản. Danh sách Fast Track chỉ xem. | Crew nhận toàn gói online, xem phương án đã duyệt, ảnh và checklist theo lỗi. Kiểm vị trí ảnh tại máy trước khi xếp hàng gửi, xem mục 2.1. PM chỉ duyệt từng dòng NORMAL sau khi nộp đủ gói. Làm lại đúng lỗi chưa đạt. Fast Track bị PM yêu cầu sửa lại quay về NORMAL cùng mã. TC 37–44. |
| Chuyển Crew · FR-19, 35, 44, 45 · SD18, 19, 21, 25 | Kiểm người làm và mã phân công nguồn ngay khi ghi. Chỉ khi A chờ hoặc đã từ chối lần đầu. Dùng chung một lượt theo nhiệm vụ. Khóa cùng giao dịch nhận việc. | `FieldTaskReadDetails.tsx`, `FieldTaskImpactPanel.tsx`, `fieldTaskActions.ts`. Cùng popup mục 1.3. Không thêm bước báo gọi hay ô lý do. | `wo-detail.tsx`, `tasks.tsx`, `crewAssignmentAuthority.ts`, `crewOfflineJournal.ts`, `crewLateClaim.ts`. A được từ chối lần đầu. B chỉ được nhận toàn gói. Máy A kết nối lại dừng gửi. TC 36, 49–55. |

### 10.3. Dữ liệu, quyền và lỗi phải dùng chung

**Đề xuất cho RP4 mục 3.4 và dữ liệu mô phỏng của FE** · Định nghĩa ngữ nghĩa trước, đối chiếu tên thật với OpenAPI trước khi kết nối. Dùng định danh trong ví dụ để hiểu quan hệ, không gửi R17 hay D1 vào trường UUID. Không tự coi tên mô tả là enum đã triển khai.

| Thao tác | Đầu vào hoặc dữ liệu cần đọc | Kết quả và cách xử lý khi lỗi |
|---|---|---|
| Đọc việc, nhận việc, chuyển Crew | Dự án, tuyến, mã nhiệm vụ hoặc gói, mã phân công, phiên bản, Crew hiện tại, số lần đổi, quyền nhận, từ chối và chuyển. Lệnh chuyển có Crew mới và mã gửi lại duy nhất. | BE kiểm tra lịch sử nhiệm vụ và chỉ chấp nhận lệnh nhận trực tuyến cho mọi nhiệm vụ Crew. NORMAL nhận cả gói. Không suy ra quyền từ bản lưu cục bộ. Trả người hiện hành, mã phân công mới, phiên bản và 1/1. Cạnh tranh lệnh nhận với chuyển hoặc hai phiên cùng đổi chỉ một phiên thắng. Mất phản hồi thì đọc lại trước khi thử cùng mã. Hủy popup không gửi lệnh. |
| Đồng bộ một lỗi | Mã do máy tạo, mã nguồn, nhiệm vụ, phân công gốc, người tạo gốc từ bằng chứng đã xác thực, mã lần thực hiện, mã lỗi nếu có, thời điểm, ảnh, vị trí, số đo gốc, đơn vị, phiên bản công thức và chính sách, m³ nếu áp dụng. | Đọc từng biên nhận. Đã nhận thì giữ mã và không cộng lại. Lỗi tạm thời chỉ thử lại phần thiếu. Phân công bị thu hồi thì dừng. Nếu chưa đủ ảnh thì giữ nháp, không công bố xong. Tệp đã xác minh chưa đồng nghĩa hồ sơ đã được nhận. |
| Trả kết quả R17 | Mã báo cáo, Case, điểm xác minh, lần giao, nguồn FIELD hoặc DRONE, kết quả tại từng điểm và bằng chứng. | BE tự nối. Đúng nguồn và đủ chứng cứ mới mở PM kết luận. Không thấy lỗi phải có kết quả kiểm tra cụ thể. Khác dự án, sai phiên bản hoặc sai phân công không ghi đè kết quả hiện hành. |
| Phát hành chính sách và cung cấp cho máy | Dự án, bản phát hành, thời điểm hiệu lực, sáu dòng, đơn vị, phép so, giới hạn nếu có, điều kiện dừng và hướng dẫn. Mỗi việc giữ mã bản và thời điểm giao đầu | Web hiện loại thiếu. BE kiểm trước tạo và giao. Khi nhận online, Mobile tải đúng bản đã gắn, lưu theo dự án và nhiệm vụ. Lỗi tải thì thử lại, không thay bằng bản khác |
| Duyệt và giao NORMAL | Mã đợt, phiên bản, đủ mã lỗi, phương án, nhận xét, lý do trả từng dòng, quyết định cuối và phiên bản đang xem. | Thiếu dòng, sai phiên bản hoặc có dòng trả thì không giao được bất kỳ dòng nào. Khi trình lại, PM gửi đủ danh sách, không bắt nhập lại phần đúng. Giao một Crew cho cả gói. |
| Duyệt kết quả | Loại thực hiện, phiên bản đợt, danh sách NORMAL đã duyệt, số dòng đủ, phần thiếu, biên nhận nộp gói, quyền duyệt và lý do khóa theo dòng. | Cùng gói có thể có dòng phát sinh Fast Track. Kiểm loại của kết quả trước. PM duyệt khảo sát và Fast Track ngay khi đủ dòng. NORMAL chờ đủ gói. Trả lỗi phiên bản cũ khi dữ liệu thay đổi sau lúc mở màn hình. |
| Xét phát hiện mới của Crew | Bản tim tuyến đã tải, hướng và hai đầu, tọa độ, sai số, loại thao tác và mốc lỗi gốc nếu có. | Trong tuyến và ≤60 m từ tim mới được lập hồ sơ. Ngoài tuyến bỏ qua. Chưa xác định được do dữ liệu thiếu thì giữ nháp tại máy và báo lấy lại vị trí hoặc tải bản tuyến. Ảnh sau NORMAL vẫn xét theo mã lỗi. |
| Gửi ảnh hoàn công NORMAL | Mã lỗi, lần sửa, phân công, ảnh, tọa độ, thời điểm, sai số và lý do nếu có. | Mobile chặn nộp khi thiếu điểm hợp lệ hoặc vượt 120 m. BE tính lại theo [mục 2.1](#gps-proof). Không nhận ảnh ngoài vùng qua đường đồng bộ khác. Web chỉ hiện ảnh đã tiếp nhận. Không áp dụng cho ảnh sau Fast Track |
| Độ phủ Drone | Nhiệm vụ, phiên bản tim tuyến, chặng, đoạn, khoảng lý trình, dải, mã clip và phiên bản, tình trạng GPS và AI. | Tổng hợp hợp các khoảng hợp lệ theo dải. Trả phần thiếu để Operator bổ sung. Không suy ra đủ độ phủ chỉ bằng số tệp hoặc tổng chiều dài. |

**Cách tính mẫu dùng chung** · Tuyến có đoạn km 2,6–3,4 thì chặng 1 và 2 mỗi chặng đóng góp 400 m trên cùng dải. Không đếm hai lần điểm giao km 3. Với loại lỗi được PM cấu hình tính khối hộp, 500 × 300 × 40 mm cho 0,006 m³. So trước khi làm tròn theo toán tử trong chính sách. Thiếu số đo, sai đơn vị, số không hợp lệ hoặc loại lỗi không có công thức thì không tự cho sửa. Nếu chỉ có chiều dài hay diện tích, giữ đúng đại lượng. Không lấy 0,006 m³ làm ngưỡng kỹ thuật.

**Dữ liệu của thiết bị sau khi tạo lại database** · Cách ly hàng đợi cũ, giữ dữ liệu cục bộ để đối soát. Không gửi lại lệnh, ảnh hoặc quyền ký từ lần khởi tạo trước. Với việc được tạo sau lần khởi tạo mới, vẫn kiểm lịch sử toàn nhiệm vụ khi đếm lượt chuyển, kể cả khi A đã từ chối.

### 10.4. Cách làm đồng thời và các phép thử bắt buộc trước khi mở tính năng

1. **Cùng dựa vào một ví dụ.** Người viết tài liệu cập nhật RP3, RP4 và ca dự kiến RP5 theo từng hàng mục 10.2. BE chốt đầu vào, đầu ra, mã lỗi, quyền và phiên bản. Web/Mobile dựng màn hình bằng dữ liệu mô phỏng từ cùng ví dụ. Không dùng số liệu mô phỏng làm bằng chứng thật cho RP5–7.
2. **Đối chiếu trước khi nối API.** Với từng thao tác, ghi yêu cầu hợp lệ, dữ liệu trả về, tình huống thiếu quyền, phiên bản cũ, mất phản hồi và gửi lại. Chốt cách đọc trạng thái từ phiên bản ứng dụng cũ. BE phát hành mô tả API cùng ví dụ. FE đối chiếu kiểu dữ liệu và quyền trước khi bỏ mock.
3. **Kiểm tra chuyển môi trường.** Dùng dữ liệu thử mới và tài khoản đúng vai trò. Chụp lại bằng chứng của lần chạy mới. Kiểm thử ngăn nhận dữ liệu chờ từ lần khởi tạo trước, cả khi máy cũ kết nối lại và ID thử tình cờ trùng.
4. **Chạy chung.** Dùng hai tài khoản Crew và hai phiên PM. Tắt mạng, đóng rồi mở lại ứng dụng, gửi gói lẫn kết quả thành công và thất bại. Đối chiếu cả màn hình, dữ liệu sau khi tải lại, nhật ký, thông báo, tổng m³ và quyền. Giữ riêng kết quả BE, mock FE và UAT trên thiết bị thật.
5. **Bật theo khả năng đã kiểm chứng.** Có thể dựng UI ngay. Chỉ bật sửa nhanh offline khi BE nhận trọn hồ sơ phát sinh không cần lệnh sửa tạo trước. Chỉ bật duyệt đợt khi mọi đường giao đều kiểm quyết định chung. Chỉ bật chuyển gói khi mọi đường nhận dữ liệu đều tôn trọng phân công nguồn. Khi quay về phiên bản cũ, giữ nháp và biên nhận, không gửi lại dữ liệu mới qua API không hiểu định dạng.

| Kịch bản liên nhóm, chưa chạy | Điều kiện đạt quan sát được |
|---|---|
| R17 có D1 và D2. Hai người báo, AI và Crew cùng chỉ D1. Một lần đồng bộ bị gửi lại. | Chỉ hai lỗi trên bản đồ khi đã xác nhận. D1 hoàn tất thì R17 là 1/2. Chỉ thông báo hoàn thành một lần sau D2. Không lộ thông tin người báo khác. |
| Crew nhận việc, mất mạng, đang đo D1 thì phát hiện D2 đạt chính sách. Khởi động lại ứng dụng sau khi đã sửa D2. | Quay lại được đúng bước. D2 có ảnh trước với GPS, ảnh sau, số đo, phiên bản và một kết quả PM. Sau khi nhận nhiệm vụ, không cần mạng để bắt đầu sửa nhanh, không tạo lệnh sửa D2 lần nữa. |
| PM trả D2 từ Fast Track sang NORMAL. Supervisor trả một dòng của đợt D2+D3 trong lúc PM thử giao D3. | Không giao được D3. Chỉ bản mới đủ D2+D3 đã được duyệt mới được giao nguyên gói. D2 không bị cộng thêm vào số lỗi. |
| A chờ nhận, hoặc A đã từ chối lần đầu. PM chuyển toàn gói sang B. Gửi lại lệnh sau khi mất phản hồi. | Một popup, cùng mã nhiệm vụ, một lượt. Lịch sử phân công A còn nguyên. B chỉ có quyền nhận. Lệnh từ máy A và nhập hộ sau chuyển bị chặn. |
| A nhận cùng lúc PM chuyển. Thử mất mạng ngay sau khi gửi lệnh nhận. | A nhận trước thì khóa chuyển kể cả chưa bắt đầu. Chuyển trước thì A không nhận được. Không lấy nháp chưa xác nhận để làm căn cứ thi công. |
| NORMAL đang 2/3, sau đó 3/3 nhưng một ảnh đang xác minh. Có D4 Fast Track và một dòng khảo sát đủ hồ sơ. | Duyệt ngay D4 và khảo sát. Chỉ sau khi đủ hồ sơ và nộp cả gói mới duyệt D1–D3. Không được tách D3 để duyệt thiếu. Trả D3 sau thi công không mở quyền đổi hay xóa kết quả D1–D2. |
| Hai máy cùng dùng tim tuyến và các điểm cách tim 60 m, 60,01 m, điểm vượt cuối tuyến 1 m. | Kết quả Mobile offline và BE giống nhau. Đúng biên được tính. Điểm ngoài bị bỏ qua kể cả khi gần một lỗi cũ. Không tăng số lỗi hoặc tổng m³. |
| Ảnh NORMAL chụp offline ở 120,01 m. Sau đó chụp ảnh mới đúng 120 m, rời hiện trường rồi đồng bộ | Ảnh đầu vẫn là nháp, ảnh mới được gửi kèm cảnh báo. Không lấy vị trí lúc gửi. Không nhân đôi lần sửa. PM chỉ mở duyệt khi gói đủ hồ sơ |
| Cùng dự án còn việc Crew chờ đồng bộ theo V1. PM thử phát hành V2. | Bị chặn và trả lý do còn task có thể dùng V1. Sau khi task cũ đóng, phát hành V2 thành công; việc giao sau đó dùng V2, việc cũ vẫn đối soát theo V1. |
| Bốn clip 10 km có một khoảng hở, một dải thiếu và phần chồng lấn. Operator gửi bản thay rồi gửi lại do mất mạng. | Nêu đúng phần thiếu. Đủ phạm vi mới hoàn thành. Không cộng phần chồng lấn, không nhân đôi kết quả AI hoặc mất clip đạt. |

### 10.5. Điều kiện để bắt đầu và để ghép bản chạy

**Có thể bắt đầu ngay** · Người soạn đối chiếu RP3, RP4, RP5 và RP6 theo mục 9.2. Web và Mobile dùng dữ liệu giả lập theo bảng dưới. BE đối chiếu các điểm ghi, phác thảo hợp đồng và viết ca kiểm thử theo kết quả mong đợi. Ưu tiên hoàn thiện tài liệu trước khi thay mã.

| Dữ liệu dùng chung | Quyền Web | Quyền Mobile | Kết quả BE cần trả |
|---|---|---|---|
| T01 giao A, A chưa nhận | PM đổi được | A nhận hoặc từ chối | 0/1, phân công A đang hiệu lực |
| T01 sau khi A từ chối | PM vẫn đổi được | A không thao tác tiếp | 0/1, không có người hiện hành, biết A từ lịch sử |
| T01 đã chuyển cho B | Không đổi lần hai | B chỉ nhận | 1/1, từ chối mọi nguồn A |
| T02 A nhận nhưng chưa bắt đầu | Không đổi dù 0/1 | A tải dữ liệu và làm offline sau khi đủ điều kiện | Khóa vì đã nhận, phân biệt với hết lượt |
| T03 đang khảo sát, có một dòng đủ và một dòng thiếu | PM duyệt dòng đủ, chưa giao NORMAL trên tuyến này | Crew tiếp tục chuyến | Mỗi dòng có quyền và biên nhận riêng |
| T04 thi công NORMAL 2/3, thêm D4 đã sửa nhanh và đồng bộ đủ | Chỉ PM được duyệt D4 | Crew hoàn thiện D3 | D4 không thay mẫu số 3, không mở duyệt D1–D3 |
| T04 đủ và BE nhận kết thúc gói | PM duyệt riêng D1–D3 | Chỉ xử lý lại dòng bị trả, giữ nguyên bộ ảnh đã chốt | Không chuyển Crew, không xóa D4, không tính lại khối lượng cũ |

**Trước khi ghép bản chạy** · Chốt kỹ thuật cho bốn điểm sau trong RP4 và ví dụ API. Nghiệp vụ đã xác nhận ghi ở mục 9.1. Các biện pháp triển khai cần được kiểm thử trước khi phát hành.

1. Nhận mọi nhiệm vụ Crew khi có mạng và tải lại quyền sau mất phản hồi. NORMAL nhận toàn gói. Không cho máy cũ bắt đầu khi còn lệnh nhận chưa gửi. Kiểm kê hàng đợi cũ trước khi cho PM đổi.
2. Dùng lịch sử nhiệm vụ để tính lượt. Giữ chỗ tuyến và phiên bản đã gắn trong khoảng chờ thay người. Từ chối của A không được giải phóng nhiệm vụ thành một lần giao đầu mới.
3. Chốt tiêu chí biên nhận kết thúc NORMAL và phản hồi nêu rõ dòng còn thiếu. Tách trạng thái tệp, kết quả từng lỗi, kết thúc gói và duyệt của PM.
4. Đối chiếu cùng bộ điểm trên BE và Mobile. Phân biệt R17 cách tim tuyến 80 m với ảnh sau NORMAL cách lỗi gốc 80 m. R17 bị chặn điều phối, còn ảnh hoàn công vẫn gắn đúng lỗi và cảnh báo PM. Với ảnh cách lỗi 125 m, kiểm tra nút nộp bị khóa và hàng đồng bộ không chứa ảnh.

**Giới hạn bằng chứng** · Đã đọc mã BE, Web và Mobile tại các mốc trên và đối chiếu với văn bản đã trích từ 15 tệp. Các lượt kiểm thử ở mục 1.3 thuộc hành vi BE cũ. Chưa sửa báo cáo gốc, mã nguồn, API, ứng dụng hoặc dữ liệu. Chưa có kiểm thử tích hợp của nghiệp vụ mới, UAT thiết bị, xác nhận thiết kế giao diện hay phê duyệt thay đổi schema.

<a id="readiness"></a>
## 11. Rà soát cuối trước khi triển khai · 13/12/2026

**Kết luận cho nhóm** · Đã đủ quyết định để sửa đặc tả, chuẩn bị dữ liệu mẫu và viết tiêu chí kiểm thử. Không còn câu hỏi chặn việc viết RP3–RP6 ở các luồng đã rà. Chưa đủ bằng chứng để phát hành chung. Bảng dưới tách quyết định nghiệp vụ khỏi cách thực hiện và kết quả đã chạy.

### 11.1. Quy tắc điều phối đã chốt · TARGET_CONFIRMED

| Tình huống | Được làm | Phải chặn |
|---|---|---|
| Khảo sát hoặc đo trên tuyến R đang diễn ra | Nhận kết quả từng lỗi. Crew đang làm được xử lý Fast Track trong phạm vi quyền. PM có thể chuẩn bị hồ sơ | Giao gói sửa NORMAL trên R, kể cả cho chính Crew đang khảo sát |
| NORMAL trên R đã giao, Supervisor chưa xác nhận hoàn tất | Crew xử lý các dòng trong gói, ghi nhận lỗi mới và xét Fast Track riêng. Tuyến khác vẫn hoạt động | Giao khảo sát hoặc đo độc lập trên R. Không tạo chuyến mới để thay người sau khi đã nhận |
| Chuẩn bị giao NORMAL | Kiểm tính khả thi của từng lỗi, phương án đã duyệt, mốc tham chiếu, ảnh và dữ liệu cần thi công | Giao gói biết trước có dòng không thực hiện được, bỏ dòng hoặc chuyển thành 2/2 để nghiệm thu khi mới làm 2/3 |
| Mất mạng trước khi nhận | Xem dữ liệu đã lưu. Kết nối lại để nhận và tải đủ dữ liệu | Nhận cục bộ, xếp lệnh nhận chờ gửi hoặc lấy quyền từ một lệnh nhận chưa có xác nhận BE. Áp dụng cho A và B, mọi nhiệm vụ Crew |
| Đã nhận online và tải đủ dữ liệu | Tiếp tục tại hiện trường khi mất mạng. Khảo sát 0 lỗi vẫn có thể kết thúc. Fast Track chỉ cần quyền hợp lệ của nhiệm vụ, chính sách phù hợp và bảo hành còn hiệu lực | Chuyển Crew sau nhận, tạo lệnh sửa nhanh riêng hoặc bắt Crew xin duyệt từng lỗi trước khi làm |

**Khóa NORMAL đến xác nhận cuối · TARGET_CONFIRMED. Cách lưu và xử lý đồng thời · PROPOSED** · Dùng định danh tuyến ổn định trong dự án, kiểm lúc ghi phân công, kể cả lệnh giao từ màn khác. Khi hai phiên PM cùng giao việc xung đột, chỉ một lệnh thành công. Lệnh còn lại trả mã nhiệm vụ đang giữ tuyến, loại việc và trạng thái. Giữ chỗ khi chờ nhận, A từ chối chờ B, đang làm và còn chờ đồng bộ. Sau khi giao B thành công, vẫn dùng cùng mã nhiệm vụ và chỗ trên tuyến. Với khảo sát hoặc đo, mở lại sau khi BE nhận kết thúc và không còn dòng bắt buộc thiếu. Với NORMAL, giữ đến khi Supervisor xác nhận hoàn tất để tránh giao chuyến mới trong lúc Crew có thể bị yêu cầu sửa lại. Việc giữ tuyến và policy lock là hai điều kiện độc lập. Tuyến đang bị giữ không tự quyết định policy lock, nhưng policy vẫn không được tạo/chỉnh/phát hành khi còn task Crew có thể dùng revision hiện hành, kể cả chờ đồng bộ. Không mở khóa theo giờ điện thoại hoặc vì một ảnh đã tải lên. Không áp dụng khóa tuyến này cho Drone.

**Cách kiểm tính khả thi · PROPOSED** · Trước khi giao, Web liệt kê đúng dòng còn thiếu mốc, phương án hoặc bằng chứng. PM hoàn chỉnh trước khi giao, thay đổi nội dung kế hoạch đã duyệt thì trình lại nguyên phiên bản. Nếu tệp bị lỗi sau giao, cho gửi lại đúng tệp và giữ kết quả đã nhận. Không thêm lựa chọn “bỏ lỗi”, không tự chuyển dòng NORMAL thành Fast Track, không có đường duyệt một phần gói.

<a id="ft-window"></a>
### 11.2. Thời hạn Fast Track phải thống nhất trên BE, Web và Mobile

**TARGET_CONFIRMED** · Bỏ trần thi công 24 giờ cả từ lúc cấp quyền và từ lúc bắt đầu đo. Crew đã nhận online được áp dụng Fast Track cho từng lỗi đủ điều kiện suốt thời hạn nhiệm vụ khi chính sách và bảo hành còn hiệu lực. Quyền chấm dứt khi công việc kết thúc hoặc một điều kiện không còn hợp lệ. Tải lại, đo lại hoặc gửi lại không kéo dài quyền.

**Ví dụ** · Nhiệm vụ kéo dài 72 giờ, chính sách và bảo hành đều còn hạn. Ở giờ thứ 25 Crew vẫn được sửa lỗi đạt ngưỡng. Nếu bảo hành hết ở giờ thứ 40 thì từ mốc đó không được bắt đầu sửa nhanh mới dù nhiệm vụ còn 32 giờ. Hồ sơ thực hiện lúc giờ thứ 39 được giữ để đồng bộ và kiểm tra theo thời điểm thực hiện.

| Điểm đối chiếu · CURRENT_VERIFIED | Việc cần sửa hoặc giữ · PROPOSED |
|---|---|
| [Quyền sửa khi xác minh lần bắt đầu](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPolicyAndAuthorization.cs#L165-L203) dùng hai phép cộng 24 giờ. [Cấp quyền offline](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/FastTrackOfflineAuthority.cs#L17-L20) còn tính từ giờ cấp. [Khâu chuẩn bị](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FastTrackPreparation.cs#L29-L46) lấy cả hạn quyền cũ | Thay đồng bộ mọi điểm tạo và kiểm quyền. BE trả mốc kết thúc sớm nhất theo nhiệm vụ, chính sách và bảo hành áp dụng cho vị trí đó. Nếu các đoạn khác hạn bảo hành, gửi dữ liệu theo đoạn. Không lấy hạn xa nhất của cả tuyến |
| [Mobile kiểm thời hạn](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewFastTrackP1Contract.ts#L48-L57) từ chối quyền dài hơn 24 giờ. [Tài liệu tích hợp P1](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/deploy/fe-handoff/FAST-TRACK-OFFLINE-P1.md) chỉ mô tả lệnh Fast Track đã có | Phát hành đồng bộ hợp đồng và ứng dụng có hỗ trợ hạn mới. Web và Mobile hiển thị cùng hạn và lý do dừng. Không để máy cũ tự tính lại, không kéo dài âm thầm quyền đã ký. Khi đăng nhập lại, khôi phục đúng nhiệm vụ và giữ chứng cứ cũ |
| [Kiểm thời điểm thực hiện và đồng bộ](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Offline/FastTrackOfflineWindow.cs#L6-L21), [tải ảnh sau tiếp nhận](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/OfflineWorkflowRepository.FastTrack.cs#L120-L143) và [bàn giao thiết bị](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Offline/OfflineHandoverGrant.cs#L45-L54) có mục đích riêng | Mốc 72 giờ của P1 là hành vi cũ. Không dùng mốc đó để từ chối dữ liệu chỉ vì trễ. Giữ riêng hạn kỹ thuật của liên kết, quyền bàn giao và lịch an toàn. Không thêm ảnh sau chốt. Không thay hàng loạt mọi số 24 trong mã |

**Điều kiện bắt buộc · TARGET_CONFIRMED** · Một phiên bản chính sách dự án phải bao quát sáu nhãn trước khi tạo và giao mọi việc Crew. Không cho tạo chuyến chỉ ghi nhận để đi vòng. Xem [màn hình và cách kiểm](#policy-gate).

**Tình huống cần bảo toàn hồ sơ · PROPOSED** · Đối với nhiệm vụ đã nhận hợp lệ và tải đủ trước đó, chặn bắt đầu sửa nhanh mới khi chính sách mất hiệu lực, thiếu dữ liệu bảo hành hoặc không xác định được thời điểm đáng tin cậy. Giữ bản nháp và bằng chứng đã thu thập. Nếu hết hạn giữa lúc thực hiện, điện thoại khởi động lại làm mất căn cứ thời gian hoặc tuyến bị thay đổi trong lúc mất mạng, giữ bằng chứng, số đo và thời điểm gốc để PM đối chiếu khi đồng bộ. Không tự nghiệm thu, không tự tạo lệnh sửa lần hai. Không giả định thiết bị offline biết ngay một thay đổi trên máy chủ. Từ chối dữ liệu sai phân công trước khi xét bất kỳ cơ chế xử lý nộp muộn nào.

### 11.3. Các điểm hiện còn vướng khi nối hệ thống

| Luồng | Bằng chứng và rủi ro | Điều kiện để ghép bản chạy |
|---|---|---|
| Khảo sát độc lập và R17 | [Tạo nhiệm vụ hiện trường](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Inspections/FieldInspectionTask.cs#L139-L165) đòi mã lỗi. [Kết luận Case](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs#L158-L164) còn chặn kết luận FIELD hoặc DRONE khi chưa có nguồn. Dễ phải tạo lỗi giả để mở chuyến | Hỗ trợ chuyến 0 lỗi. Kết quả xác minh đi đúng điểm, lần giao và Case. Phân biệt “đã kiểm tra, không thấy lỗi” với “chưa có kết quả”. Không cho chuyến trống tự đóng R17. TC-RG-11–13, 17–18 |
| Reporter và GPS | [Mobile tạo dữ liệu vị trí](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/types/position.ts#L146-L163) chấp nhận sai số rỗng. [Kiểm tra điều phối](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Cases/RoutingMapRepository.Decisions.cs#L162-L175) trả về sớm khi thiếu nguồn. [Ca BE hiện hành](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.UnitTests/Inspections/FieldLocationComparisonTests.cs#L8-L17) còn kiểm mốc 100 m | Kiểm lại khi Supervisor ghi quyết định, kể cả yêu cầu thiếu nguồn hoặc phiên bản cũ. Reporter cách tim 80 m bị chặn. Ảnh NORMAL cách lỗi 80 m được nộp kèm cảnh báo, trên 120 m chỉ lưu nháp. Không đổi mốc gợi ý trùng. TC-RG-05–10, 22, 43 |
| Phân công và chính sách | Các đường nhận chờ gửi, nhập hộ, chuyển người và nhiệm vụ phát sinh còn dùng quyền khác nhau theo [mục 10.1](#parallel). Nếu chỉ chặn nút, máy cũ vẫn có thể gửi lệnh | Bắt buộc đủ bộ chính sách khi tạo và giao. Kiểm quyền tại BE, không coi lệnh nhận lưu khi offline là quyền làm việc. Chuyển A sang B không nhả tuyến. Tải chính sách thất bại thì tải lại đúng bản. Không cấp Fast Track khi chưa có quyền. TC-RG-23–25, 30, 36, 49–55 |
| NORMAL và Fast Track | [Gói hiện tại](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPackage.cs#L10-L29) ràng buộc theo một lỗi. [Luồng phát hiện mới](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FieldDiscovery.cs#L43-L92) có bước tạo việc sửa. Web đang duyệt từng dòng bằng nhiều lệnh | Đề xuất quản lý đợt nhiều lỗi ở cấp cao hơn, giữ hồ sơ từng lỗi. Quyết định cả phiên bản phải ghi một lần. Lỗi mới sửa nhanh có một hồ sơ, không phát sinh lệnh làm lại hay tăng mẫu số gói NORMAL. Giữ [Supervisor xác nhận cuối NORMAL và PM xác nhận Fast Track](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairWork.cs#L398-L421). TC-RG-19–21, 37–45 |
| Drone, AI và nguồn lỗi | [Hợp đồng worker AI](https://github.com/khoa025ne/roadguard-ai-engine/blob/1d101f5bd97c9c0041f98b7b9f2e0c724e11c21f/src/api/be_worker_contract.py#L8-L27) có mã video và lần xử lý. [BE đọc kết quả](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Processing/RealAiCandidateRepository.cs#L17-L53) kiểm lần chạy của công việc AI. Các kiểm tra đó chưa chứng minh đủ tuyến hay clip còn được dùng trong nhiệm vụ | Nếu nộp bản sửa cho clip chặng 3 khi AI bản cũ đang chạy, chỉ bản mới đóng góp độ phủ. Không tự đưa kết quả cũ vào danh sách duyệt hiện hành. Giữ lịch sử nếu PM đã xác nhận, không xóa lỗi thật hoặc tự cộng thêm lỗi. Khung hình chồng nhau chỉ là nguồn, chờ PM kết luận. TC-RG-01–04, 14–16, 46 |

### 11.4. Thứ tự bàn giao và bằng chứng

1. **RP3 trước** · Cập nhật BR-30/31, 35, 39–44, 46 và FR-19, 25, 32–35, 41, 44–45. Ghi rõ điều kiện đủ bộ chính sách và thời điểm Supervisor mở tuyến. Sửa cả Activity Diagram, State Machine, bảng chuyển bị cấm và quyền UI. Ghi rõ ở đâu phải có mạng, thời điểm tuyến được giao tiếp và khi nào PM được duyệt.
2. **RP4 cùng ví dụ cho hai ứng dụng** · Đối chiếu SD10/11, 13, 15/16, 18/19, 21 và 25. Chốt phiên bản hợp đồng, hạn quyền, lý do khóa, biên nhận, dữ liệu chuyến trống và quyết định cấp đợt. Giữ các ví dụ T01–T04 ở mục 10.5. Kiểm dữ liệu đang làm và máy cũ trước khi bật quy tắc mới.
3. **RP5 và RP6** · Dùng biến thể trong 55 ca dự kiến, không cộng thêm kết quả đã chạy. TC-RG-24 thử bộ thiếu đúng một loại, nháp, thu hồi và lỗi tải. TC-RG-25 thử giờ thứ 25, đúng lúc hết hạn và nộp sau khi hết hạn. TC-RG-30 thử giao ngược chiều từ hai phiên PM. TC-RG-42 thử gói 2/3 và đủ 3/3 nhưng thiếu ảnh hợp lệ. TC-RG-51 thử mất mạng trước và ngay sau khi nhận cho mọi loại việc Crew. RP6 phải cho thấy thông báo tương ứng. RP1, RP2 và RP7 đối chiếu phạm vi, rủi ro và số liệu theo các mục trước.

**Kiểm tra đã chạy · CURRENT_VERIFIED cho mã hiện tại** · Bản trích BE `355e70da` đạt **84/84** kiểm thử đơn vị chọn lọc, gồm 43 ca thời gian, quyền và chính sách Fast Track, 11 ca so vị trí, 18 ca nghiệp vụ hiện trường và 12 ca hợp đồng AI. Mã AI do BE ghim tại `1d101f5b` đạt **12/12** ca [kiểm hợp đồng worker](https://github.com/khoa025ne/roadguard-ai-engine/blob/1d101f5bd97c9c0041f98b7b9f2e0c724e11c21f/tests/test_be_worker_contract.py) bằng dữ liệu mẫu đi kèm BE. Hai bộ kiểm riêng, không phải 96 kịch bản đầu cuối. Mốc 17 lượt tại mục 1.3 thuộc lần rà trước.

**Giới hạn** · Các ca hiện tại còn kiểm quy tắc cũ. Chưa chạy nghiệp vụ mới trên Web, Mobile, thiết bị mất mạng, mô hình AI thực, hệ thống triển khai hay dữ liệu thật. Chưa có đánh giá độc lập cho lần rà này. Chưa đánh giá chất lượng nhận dạng bằng các ca hợp đồng. Không dùng các số trên để công bố đã đạt yêu cầu mới trong RP5 hoặc RP7.

<a id="handoff-final"></a>
## 12. Bàn giao cho BE, Web, Mobile và QA · quyết định mới nhất ngày 13/12/2026

**Đọc trước khi chia việc.** Mục này thay thế các đề xuất cũ cho phép tạo nhiệm vụ khi chưa có chính sách, nhận offline, cắt quyền sửa sau 24 giờ hoặc mở tuyến khi Crew vừa nộp gói. Chủ tài liệu tự sửa RP1–RP7. Các đường dẫn mã và hành vi hiện có là **CURRENT_VERIFIED** qua đọc mã tại các phiên bản ở mục 11. Quy tắc đã chốt là **TARGET_CONFIRMED**. Cách lưu, dữ liệu trao đổi, lời nhắn bổ sung và cách triển khai dưới đây là **PROPOSED**, chưa phải hợp đồng API đã phát hành.

[Điều kiện tạo việc](#policy-gate) · [1. Nhận online](#online-only) · [2. Hạn thi công](#remove-cap) · [3. Gói NORMAL](#normal-group) · [4. Khảo sát](#survey-zero) · [5. Trả kết quả R17](#return-r17) · [6. Trang duyệt](#approval-web) · [7. Clip](#clip-retry) · [8. Đồng bộ](#joint-gates)

<a id="policy-gate"></a>
### 12.0. Một chính sách dự án trước khi tạo và giao mọi nhiệm vụ Crew

**TARGET_CONFIRMED** · Áp dụng cho khảo sát kể cả chuyến chưa có lỗi, đo đạc, xác minh FIELD và gói NORMAL. PM tạo, duyệt và phát hành một chính sách dự án. Supervisor chỉ xem. Thiếu bản đầy đủ thì chặn cả khi chỉ đo một loại. Không áp dụng cho nhiệm vụ chỉ bay Drone, tiếp nhận Reporter, xem kho, lập dự thảo kế hoạch hoặc thiết lập chính sách.

```text
PM chọn dự án → bấm Tạo nhiệm vụ hoặc Giao Crew
├─ Không đọc được dữ liệu → giữ lựa chọn → Thử lại
├─ Chưa đủ bộ → hiện loại thiếu → Thiết lập chính sách đúng dự án
│  └─ PM hoàn thiện và phát hành → quay lại → kiểm lại từ đầu
└─ Đủ bộ → kiểm tuyến và quyền → khi giao lần đầu, giữ tuyến và gắn bản có hiệu lực
   └─ Crew nhận online → tải tuyến, đúng bản đã gắn, hạn và hồ sơ → làm offline
```

**Web PM** · [Đo đạc hiện trường → Tạo nhiệm vụ](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/field-tasks/MeasurementsTab.tsx#L185-L258) tại `/pm/field-tasks`. Kiểm trước khi `handleOpenCreateModal` mở biểu mẫu. Dùng chung điều kiện ở [Giao Crew](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/AssignCrew.tsx#L145) và mọi lối tạo từ bản đồ, Case, danh sách lỗi hoặc gói. Kiểm lần nữa khi lưu.

| Kết quả máy chủ | PM nhìn thấy và làm gì | Dữ liệu được ghi |
|---|---|---|
| Chưa có bản phát hành | “Cần phải có chính sách Fast Track trước khi tạo nhiệm vụ”. Chuyển tới [màn thiết lập](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/FastTrackDispatch.tsx#L82-L123) tại `/pm/fast-track` và mở biểu mẫu tạo | Không tạo việc, phân công, thông báo giao hoặc khóa tuyến |
| Không có bản hợp lệ và nháp còn thiếu | “Chính sách còn thiếu quy tắc cho nứt dọc.” Hiện từng dòng thiếu, dẫn đến biểu mẫu | Giữ nháp. Nếu đã có V1 hợp lệ, nháp V2 không ảnh hưởng việc giao theo V1 |
| Không tải được, không có quyền hoặc chưa chọn dự án | Thử lại, báo quyền hoặc yêu cầu chọn dự án tương ứng. Không báo nhầm là thiếu chính sách | Không tự tạo chính sách và không cho giao bằng dữ liệu cũ |
| Đã đủ | Trở lại đúng dự án, tuyến, các điểm và Crew đã chọn. Kiểm lại rồi để PM bấm tạo hoặc giao | Một lần ghi khi hợp lệ. Hủy hoặc bấm quay lại không tự tạo nhiệm vụ |

**BE xác định đủ bộ như thế nào · PROPOSED**

1. Đối chiếu đúng sáu mã tại [mục 13](#ft-six). [API đọc danh mục](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.API/Controllers/DefectTypesController.cs#L13-L27) cần phân biệt tập cố định với dữ liệu lịch sử. Không dùng số dòng thô, không lấy các mã phát sinh từ UI. Nếu thiếu ánh xạ thì báo rõ cho nhóm kỹ thuật.
2. [Cấu trúc hiện hành](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPolicyAndAuthorization.cs#L25-L58) có một `DefectTypeCode`, [số phiên bản](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Repairs/RepairPolicyRepository.cs#L103-L114) tăng theo dự án. Đề xuất mỗi lần phát hành ghi một phiên bản trọn vẹn với sáu quy tắc riêng. Không ghép các dòng từ nhiều phiên bản. Không dùng [bản Web đang chọn](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/fast-track/useFastTrackPolicy.ts#L91-L103) làm căn cứ cấp quyền.
3. BE trả mã dự án, phiên bản hiện hành cho việc mới, sáu quy tắc, mã thiếu, lý do và quyền thao tác. Với việc đã giao, trả phiên bản gắn tại lần giao đầu. Mobile tải theo nhiệm vụ, kể cả khi V2 đã phát hành. Không dùng API quản trị của PM trên máy Crew.
4. Kiểm trước khi tạo và kiểm lại trong giao dịch giao lần đầu. Nếu chỉ tạo trước rồi giao sau, chọn bản có hiệu lực khi giao. Khi giao đồng thời với phát hành, BE khóa theo thứ tự giao dịch: nếu task pin V1 trước thì publish V2 bị chặn; nếu publish V2 ghi trước thì task mới pin V2. Không lấy giờ do điện thoại gửi. Ghi phân công, giữ tuyến và gắn phiên bản cùng thành công hoặc cùng hoàn tác.
5. Một dòng có thể chỉ định “Không sửa nhanh” hoặc “Chỉ quan sát”. Dòng có quyết định rõ ràng được tính đủ. Để trống hoặc trùng mã không được tính đủ. Không nhập ngưỡng 0 để lách kiểm tra. Khi V2 chưa phát hành, V1 hợp lệ vẫn dùng để giao việc.

<a id="online-only"></a>
### 12.1. Mobile không còn hỗ trợ nhận nhiệm vụ offline

**TARGET_CONFIRMED** · Xóa lựa chọn **Nhận và bắt đầu offline** cho mọi nhiệm vụ Crew. Không tạo lệnh nhận gửi sau. Mất mạng trước khi nhận thì hiện “Cần kết nối mạng để nhận nhiệm vụ”. Chỉ sau khi BE xác nhận đúng Crew đang được giao và máy tải đủ dữ liệu mới cho **Bắt đầu offline**. Với NORMAL, một lần nhận cho cả gói.

| Nhóm thực hiện | Điểm phải sửa hoặc kiểm lại | Kết quả cần đạt |
|---|---|---|
| Mobile giao diện | Cả [nhánh Fast Track](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/components/crew/CrewOfflineFieldTask.tsx#L436) và [nhánh hiện trường](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/components/crew/CrewOfflineFieldTask.tsx#L552-L554) dùng trạng thái `NewAssigned`. Dùng [lệnh nhận online](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewApi.ts#L1107) | Nút không tạo quyền cục bộ. A có nhận hoặc từ chối, B chỉ nhận. Khi chờ phản hồi, không mở thi công |
| Mobile dữ liệu | [Tạo chuỗi sự kiện](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewOfflineField.ts#L59-L117), `crewFastTrackP1Contract.ts:156`, `crewFieldTaskRecovery.ts:21,36`, `crewOfflineJournal.ts:413`, `crewOfflineProtocol.ts:155–219`, `src/offline/crewSignedSync.ts:126,252` | Bỏ sinh và phát lại `FIELD_ACCEPT` để cấp quyền mới. Dữ liệu lịch sử vẫn đọc được. Lệnh cũ chưa được BE công nhận phải đối soát, không tự nối sang `FIELD_START`. Không xóa ảnh thật đang chờ |
| BE | [Nhận và bắt đầu](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.Business.cs#L45-L74), `FieldInspectionWorkflowRepository.OfflineAdmission.cs:16`, `OfflineAdmissionValidator.cs:41,265`, `OfflineWorkflowRepository.FastTrack.cs:34–38,68`, `OfflineWorkflowRepository.Sync.cs:415–418` | Kiểm biên nhận online đúng nhiệm vụ, phiên bản, phân công và người gốc cho cả đồng bộ thường, Fast Track, gói ký và nhập hộ. Không cho chuỗi nhận rồi bắt đầu trong gói offline tự tạo quyền |

**Mất phản hồi sau nhận** · Đọc lại đúng nhiệm vụ. Nếu BE đã ghi, khóa đổi người và tiếp tục tải phần thiếu. Nếu chưa ghi, cho nhận lại online khi vẫn còn quyền. Nếu PM đã chuyển, A chỉ thấy đã thu hồi. Một lần đổi tính trên lịch sử toàn nhiệm vụ, kể cả A từ chối. Xem [popup và tranh chấp giữa hai thao tác](#handover).

<a id="remove-cap"></a>
### 12.2. Gỡ đúng giới hạn 24 giờ trên BE và Mobile

**TARGET_CONFIRMED** · Hạn sửa nhanh phụ thuộc nhiệm vụ, hiệu lực chính sách đúng loại và bảo hành đúng vị trí. Lấy mốc sớm nhất trong các mốc kết thúc áp dụng. Kiểm cả trạng thái thu hồi và kết thúc công việc. Bản chính sách hiện có thời điểm phát hành và thu hồi, chưa thấy trường ngày hết hạn riêng trong lớp trên. Không giả định có trường này hay tự điền ngày hết hạn bằng giờ phát hành cộng 24.

| Phạm vi | Vị trí hiện hành | Hướng đổi |
|---|---|---|
| BE cấp quyền từ mốc bắt đầu | [RepairPolicyAndAuthorization.cs, dòng 172 và 189](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPolicyAndAuthorization.cs#L165-L203) | Bỏ cả hai phép cộng 24 giờ khi ghi và xác minh lại mốc bắt đầu. Giữ nguồn thời gian gốc |
| BE cấp quyền khi tải dữ liệu | [FastTrackOfflineAuthority.cs, dòng 18](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Offline/FastTrackOfflineAuthority.cs#L17-L20) và [FastTrackPreparation, dòng 29–46](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Repairs/RepairWorkflowRepository.FastTrackPreparation.cs#L29-L46) | Bỏ `issuedAt.AddHours(24)` trong phép lấy hạn nhỏ nhất và không nhận lại hạn bị cắt từ quyền cũ. Cấp theo việc đã nhận và bộ chính sách, không phụ thuộc lệnh sửa nhanh tạo trước |
| BE đồng hồ hạn và thông báo | [DeadlineClock.cs, dòng 61–62](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Clocks/DeadlineClock.cs#L53-L77), [nơi tạo đồng hồ](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.RepairFirstStart.cs#L40-L50), [nơi đối chiếu thông báo](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Messaging/H6DeadlineNotificationSourceAdapter.cs#L224-L250) | Tách riêng `FastTrackExecution` khỏi nhóm cố định 24 giờ. Dùng cùng hạn với quyền thực thi. Nếu chỉ đổi quyền, phép kiểm `ExpiresAt` với `OriginalDueAt` có thể loại thông báo. Không tạo đồng hồ giả cho lỗi chưa có lệnh |
| Mobile | [crewFastTrackP1Contract.ts, dòng 54](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/crewFastTrackP1Contract.ts#L48-L57) và [hướng dẫn cũ, dòng 27](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/docs/specs/02_Business-Workflows/08_FastTrack-Policy-and-Confirmation.md#L27) | Bỏ điều kiện từ chối `expires > issued + 24 * hour`. Vẫn kiểm thứ tự mốc giờ, chữ ký, đúng nhiệm vụ và hạn đồng bộ. Đồng hồ đếm ngược đọc hạn BE gửi. Sửa mô tả cũ khi phát hành |
| Kiểm thử và tài liệu tích hợp | [FastTrackOfflineAuthorityTests.cs](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.UnitTests/Offline/FastTrackOfflineAuthorityTests.cs#L17), [HuyFinalDeadlineClockTests.cs](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/tests/RoadGuardSystem.UnitTests/Clocks/HuyFinalDeadlineClockTests.cs#L37), `tests/Shared/ND01OriginalWindowFixture.cs:125`, [tài liệu P1](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/deploy/fe-handoff/FAST-TRACK-OFFLINE-P1.md) | Thay kỳ vọng cũ cho quyền mới. Thử ở giờ 25 của nhiệm vụ 72 giờ, bắt đầu muộn, tải lại, hết bảo hành sớm hơn, đúng lúc hết hạn và chờ đồng bộ. Kiểm lịch thông báo không báo sai sau ngày đầu |

**Giữ riêng** · Hạn đồng bộ P1 hiện cộng 72 giờ sau hạn thi công. Mốc tải tệp đã chụp sau tiếp nhận của code cũ ở `OfflineWorkflowRepository.FastTrack.cs:86,139`, `FastTrackOfflineReviewSource.cs:156` và phần kiểm tra trong `CrewOfflineFieldTask.tsx:404` có mục đích khác. Chỉ dùng mốc cũ để theo dõi trễ, không từ chối tiếp nhận vì trễ tại `FieldInspectionWorkflowRepository.cs:330`, `OfflineWorkflowRepository.Sync.cs:433`, `OfflineWorkflowEngine.cs:152`, thời hạn chuyển dữ liệu tại `OfflineHandoverGrant.cs:51` và lịch an toàn tại `TemporarySafetyMeasure.cs:46`, `crewSafetyDraft.ts:23`. Không đổi đồng loạt các giá trị 24.

**Chuyển phiên bản · PROPOSED** · Quyền cũ đã ký không tự gia hạn. Đọc lại quyền khi online và cấp lại đúng phân công theo hợp đồng mới. Máy chưa hỗ trợ phải báo yêu cầu cập nhật trước khi nhận quyền mới. Bằng chứng đã tạo hợp lệ vẫn theo luồng đối soát riêng. Hết hạn không tự xóa ảnh và không tự mở tuyến NORMAL.

<a id="normal-group"></a>
### 12.3. Một gói NORMAL nhiều lỗi, một Crew và một lần nhận

**CURRENT_VERIFIED** · [RepairPackage](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Repairs/RepairPackage.cs#L10-L29) hiện gắn một mã lỗi. Một hạng mục hiện có chưa chắc tương ứng một lỗi riêng. Gộp hàng trên Web không bảo đảm cùng người nhận hoặc cùng quyết định ở BE.

**PROPOSED** · Thêm cấp đợt và phiên bản quản lý danh sách lỗi thực tế, tái sử dụng hồ sơ chi tiết theo mã lỗi. Giữ liên hệ giữa phiên bản được duyệt, từng hồ sơ, phương án, ảnh gốc, vị trí, lần thi công và kết quả. Một đợt cùng dự án và tuyến có một phân công, một lần nhận và tối đa một lần chuyển người trước nhận. Không tạo ba lượt đổi khi gói có ba lỗi. Bản cũ một lỗi giữ lịch sử, có thể hiển thị như gói một dòng sau khi đối chiếu dữ liệu.

| Mốc | Ai thao tác và điều kiện | Điều không được xảy ra |
|---|---|---|
| Lập kế hoạch | PM đưa D1–D3 vào bản v1, ghi phương án thi công và bằng chứng từng lỗi. Fast Track đã được PM chấp nhận nằm ở phần chỉ xem | Không đưa khung AI chưa xác nhận vào gói. Không có NORMAL thì không tạo gói rỗng |
| Phê duyệt trước sửa | Supervisor nhận xét từng lỗi. Chỉ một quyết định có hiệu lực cho toàn phiên bản. Trả D3 thì PM trình lại đủ D1–D3 ở v2 | Không giao D1–D2 trước, không tái dùng phê duyệt v1 cho v2 |
| Giao và nhận | PM kiểm đủ chính sách, tuyến trống, phương án và khả năng thực hiện cả ba. BE giữ tuyến. Crew nhận online cả gói và xem phương án từng lỗi | Không gọi đường giao lẻ để chia người. Không cho Crew thay danh sách đã duyệt |
| Thi công | Mỗi dòng giữ lần làm, ảnh và trạng thái riêng. D4 mới đủ Fast Track được xử lý riêng. D4 không đạt thì về kho cho PM | D4 không làm mẫu số 3 đổi thành 4. Dòng Fast Track đã đủ được PM duyệt ngay |
| Nộp và hậu kiểm | Khi máy chủ nhận đủ 3/3, bằng chứng từng dòng hợp lệ và có biên nhận nộp cả gói, PM mới duyệt từng lỗi. PM trả D3 thì đúng Crew làm lại D3 trên cùng gói, lưu lần cũ | 2/3 hoặc 3/3 còn tệp chờ đều chưa mở duyệt. Không xóa kết quả đạt của D1–D2, không đổi Crew hoặc nhả tuyến |
| Nghiệm thu cuối | Khi PM xác nhận tất cả dòng đạt, Supervisor xác nhận hoàn tất tại **Nghiệm thu đóng đợt**. BE ghi hoàn tất và mở tuyến cùng giao dịch | Đang chờ xác nhận hoặc cần khắc phục thì tuyến vẫn khóa. Nhấn lại không tạo hai lần đóng hay giải phóng khóa của chuyến kế tiếp |

**Phân biệt hai lần trả** · Trước sửa, trả **kế hoạch** làm mất quyền giao của cả phiên bản. Sau sửa, PM trả **kết quả** một lỗi thì chỉ làm lại lỗi đó. Riêng kết quả Fast Track bị PM yêu cầu sửa lại đi vào kho NORMAL với cùng mã lỗi, không sửa nhanh lần hai.

<a id="survey-zero"></a>
### 12.4. Khảo sát toàn tuyến có thể kết thúc với 0 lỗi

[FieldInspectionTask hiện yêu cầu mã lỗi](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.BusinessObjects/Inspections/FieldInspectionTask.cs#L139-L165). **PROPOSED** · Dùng chuyến theo dự án và tuyến làm hồ sơ chính. Danh sách điểm đã giao và danh sách phát hiện có thể rỗng. Không nới ràng buộc mã lỗi đối với hồ sơ sửa cụ thể, không dùng mã giả hay tọa độ 0,0.

1. PM kiểm đủ bộ chính sách và tuyến trống, giao một Crew. Crew nhận online, tải tim tuyến, hai đầu tuyến, phiên bản chính sách, bảo hành và dữ liệu cần thiết. Chuyến độc lập không cần mã Case.
2. Mỗi phát hiện hợp lệ trong tuyến có mã cục bộ duy nhất, một tọa độ gốc, nhiều ảnh và trạng thái riêng. Nếu đủ Fast Track, Crew được sửa tại chỗ. Đồng bộ lại không sinh lỗi thứ hai. PM duyệt từng dòng đủ dữ liệu ngay khi nhận.
3. Khi không phát hiện lỗi, Crew chọn **Kết thúc chuyến, không phát hiện lỗi**. Khi offline, máy hiển thị “Chờ đồng bộ kết thúc”. BE xác nhận đúng phân công, số dòng dự kiến và không thiếu tệp bắt buộc rồi mới mở tuyến. Không tính hàng chờ chưa gửi là 0 lỗi. Không tạo lỗi, khối lượng, điểm heatmap hoặc thông báo sửa xong cho Reporter.
4. Với chuyến có điểm bắt buộc, từng điểm cần kết quả riêng. Một lần kết thúc chuyến không thay cho kết quả từng điểm. Không cho bổ sung ảnh vào dòng đã chốt. Nếu phải trở lại hiện trường sau khi đã mở tuyến, xếp chuyến mới theo khóa tuyến, không tự kích hoạt lại chuyến cũ.

<a id="return-r17"></a>
### 12.5. Tự đưa kết quả FIELD và DRONE về đúng báo cáo

**R17** là mã Reporter theo dõi. **K17** là hồ sơ PM dùng để xác minh. Dữ liệu cần giữ ngay khi PM bấm **Giao xác minh** gồm mã dự án, tuyến, K17, điểm cần kiểm, phương thức, phiên bản hồ sơ và lần giao. Crew chỉ chọn điểm trong nhiệm vụ đã giao. Không chọn lại R17 và không nối báo cáo bằng khoảng cách.

```text
R17 → Supervisor kiểm tuyến → K17 → PM giao xác minh từng điểm
├─ FIELD → kết quả tại đúng điểm + bằng chứng hợp lệ
└─ DRONE → dữ liệu phủ đúng điểm + PM xác nhận kết quả
                ↓
BE đối chiếu lần giao hiện hành → cập nhật K17 → PM kết luận
                ↓
R17 hiển thị tiến độ từng lỗi → thông báo hoàn tất một lần khi đủ
```

- **Có lỗi.** FIELD đồng bộ đúng điểm hoặc PM duyệt nguồn DRONE. PM kết luận và gắn với lỗi thực tế đã có hoặc tạo lỗi mới. Không tự sinh hai lỗi vì vừa có Crew vừa có AI. Khung AI chưa duyệt chỉ là đề xuất.
- **Không thấy lỗi.** Cho lưu kết quả âm có lý do và bằng chứng đúng điểm, không bắt tạo mã lỗi thật. Với Drone, PM phải xác nhận dữ liệu phủ đủ điểm. AI không trả khung chưa đủ căn cứ kết luận âm.
- **Chưa đủ nguồn.** Nêu rõ thiếu điểm, thiếu tệp, chưa có quyết định AI hoặc sai lần giao. Giữ [điều kiện kết luận của Case](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs#L158-L164). Bổ sung đường ghi nguồn hợp lệ để chấm dứt tình trạng `source_not_ready` sau khi đã có kết quả. Không cho đổi sang thủ công để bỏ qua kiểm tra.
- **Gửi trùng hoặc kết quả cũ.** Dùng cùng định danh kết quả để thử lại. Nếu lỗi khi cập nhật K17 sau khi đã lưu tệp, tự thử cập nhật lại, hiển thị đang xử lý và có danh sách đối soát cho PM. Không bắt Crew liên kết thủ công. Lần giao cũ không ghi đè lần mới. Chuyến độc lập 0 lỗi và phát hiện B ở điểm khác không kết luận thay điểm A.
- **Một báo cáo hai lỗi.** PM có thể tách hai lỗi thực tế, giữ từng nguồn. R17 theo dõi riêng A và B, hoàn thành A thì hiển thị 1/2. Chỉ thông báo hoàn tất một lần khi xử lý đủ. Xem [bảng kết quả](#flow).

<a id="approval-web"></a>
### 12.6. Mục 6 nằm ở trang nào và “duyệt từng lệnh” nghĩa là gì?

**TARGET_CONFIRMED · Trưởng nhóm duyệt ngày 13/12/2026** · Supervisor đánh giá từng dòng NORMAL rồi chốt toàn bộ phiên bản kế hoạch trong một giao dịch. Một dòng bị trả thì trả cả phiên bản. Không được giao riêng những dòng đã đạt.

**Đường vào trên Web Supervisor** · [Thẩm duyệt & Nghiệm thu → Phê duyệt gói](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/config/navigationCore.ts#L317-L335) tại `/sup/proposals`. [Trang chi tiết](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/App.tsx#L191-L197) có đường dẫn `/sup/proposals/:id`. Đây là phê duyệt phương án **trước sửa**. Sau sửa dùng **Nghiệm thu đóng đợt** tại `/sup/acceptance`.

| Lối vào hiện tại | Hành vi đọc được từ mã Web |
|---|---|
| Nút [Duyệt ở danh sách](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/repair-proposals/ProposalTableRow.tsx#L164-L172) | [handleQuickApprove](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/repair-proposals/useRepairProposalsState.ts#L168-L178) mở cửa sổ chi tiết theo mã gói. [Cửa sổ này](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28pm%29/repair-proposals/ProposalDetailModal.tsx#L428-L468) có thao tác phê duyệt hạng mục thông thường đã chọn. Bấm mở chưa phải duyệt tất cả |
| Nút [Duyệt nhanh tất cả mục](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28sup%29/proposal-approval/ApprovalDetailHeader.tsx#L102-L105) ở trang chi tiết | [handleBatchApproveAll](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28sup%29/proposal-approval/useProposalApprovalState.ts#L232-L251) lọc các mục Normal chờ duyệt rồi gọi lần lượt `await approveOne(it.id, reason)`. [Dịch vụ Web](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/api/services/repairWorkflowService.ts#L229-L247) gửi yêu cầu duyệt theo mã hạng mục |

**Ví dụ rủi ro** · Supervisor bấm một nút để duyệt ba hạng mục. Web gửi ba yêu cầu riêng tới máy chủ. Nếu hai yêu cầu đầu thành công và yêu cầu cuối lỗi mạng, hai mục đầu có thể đã được ghi duyệt. Đây là ý của “từng lệnh”. Không có nghĩa Supervisor phải bấm ba lần. Ba hạng mục trong ví dụ chưa chắc là ba lỗi riêng trong mô hình hiện tại.

**Đích chung cho cả hai màn** · Supervisor xem bản đồ, ảnh, phương án và ghi nhận xét theo từng lỗi. Chưa đủ nhận xét bắt buộc thì chưa chốt. Gửi một quyết định kèm mã đợt, phiên bản, toàn bộ mã dòng và kết quả từng dòng, lý do cho dòng trả, mã chống gửi trùng. BE kiểm đủ, không lặp, không thừa, không lẫn Fast Track và còn đúng phiên bản. Ghi toàn bộ hoặc hoàn tác toàn bộ. Một dòng bị trả thì trả nguyên phiên bản. Mất phản hồi phải đọc lại kết quả trước khi gửi lại. Không để nút cũ, đường dẫn khác hay API duyệt lẻ mở quyền giao. Hai tab chốt trái nhau thì chỉ phiên bản còn hiện hành được ghi.

<a id="clip-retry"></a>
### 12.7. “Thay clip” là nộp lại đúng phần không dùng được

**TARGET_CONFIRMED · Trưởng nhóm duyệt ngày 13/12/2026** · Giữ các clip đạt yêu cầu. Operator chỉ bổ sung hoặc nộp lại phần thiếu, hỏng hay sai chặng. Không yêu cầu nộp lại toàn tuyến.

**Ví dụ** · Một nhiệm vụ 10 km có bốn chặng bay minh họa 0–3, 3–6, 6–9 và 9–10 km. Một chặng có thể cắt qua nhiều đoạn khác bề rộng. Chặng 3 thiếu GPS, còn 1, 2 và 4 đạt. Operator thấy phạm vi cần bổ sung và lý do. Không yêu cầu quay lại cả tuyến hoặc bốn clip cho mỗi đoạn.

| Tình huống | Thao tác Operator | BE và AI xử lý |
|---|---|---|
| Mất mạng, tệp gốc vẫn đúng | **Tiếp tục tải** hoặc gửi lại đúng tệp | Giữ định danh lần tải, không tạo phiên bản nội dung hoặc chạy AI hai lần |
| GPS thiếu nhưng có thể bổ sung đúng dữ liệu | **Bổ sung GPS** cho tệp liên quan | Đối chiếu thời gian, vị trí, tệp và phạm vi. Chỉ đưa phần đạt vào xử lý. Không bắt bay lại nếu dữ liệu đã đủ |
| Clip hỏng hoặc sai chặng | **Nộp lại chặng 3** bằng tệp đúng, quay lại khi cần | Giữ lịch sử, kiểm tệp mới trước khi cho dùng. Chỉ phiên bản hợp lệ hiện hành đóng góp độ phủ và kết quả AI. Không ghi đè tệp cũ |
| Bốn clip tốt nhưng thiếu 100 m | **Bổ sung phần còn thiếu** | Hợp nhất các khoảng phủ hợp lệ theo từng phần đường. Phần chồng nhau chỉ tính một lần. Không bỏ một clip tốt chỉ vì thiếu đoạn khác |

[BE hiện kiểm phạm vi bổ sung GPS](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.GpsSupplement.cs#L15-L40) theo phạm vi dữ liệu đã nộp và các yêu cầu con. [Mobile có luồng nộp bộ dữ liệu](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/src/api/droneDatasetWorkflow.ts#L360-L488) và [màn tải](https://github.com/tungnvse182691/FE_Drone_Mobile/blob/594e10e52e806d50657bc3deab976d3718fdb7bc/app/%28drone%29/upload.tsx). Chưa có căn cứ kết luận hệ thống đã thay riêng từng chặng. **PROPOSED** · Giữ một nhiệm vụ tổng và một danh sách phiên bản tệp sử dụng. Khi nộp bản mới, tham chiếu lại các tệp tốt, chỉ truyền phần thay đổi. Kiểm chặng, phiên bản, quyền Operator và lần AI trả về. Kết quả AI cũ đến trễ không được tự thay kết quả mới, xóa lỗi PM đã xác nhận, tăng heatmap hay kết luận nhầm K17. Đủ số clip chưa có nghĩa đủ độ phủ.

<a id="joint-gates"></a>
### 12.8. Giao cùng một quy tắc cho BE, Web, Mobile và QA

#### Giữ tuyến và giữ phiên bản của nhiệm vụ

| Đối tượng | Bắt đầu và phạm vi | Điều kiện áp dụng | Ví dụ |
|---|---|---|---|
| Tuyến | Một nhiệm vụ Crew được giao trên tuyến, kể cả chờ nhận, chờ thay sau từ chối và chờ đồng bộ. Dùng định danh tuyến ổn định | Khảo sát hoặc đo khi BE xác nhận kết thúc đủ hồ sơ. NORMAL chỉ khi Supervisor xác nhận hoàn tất | PM duyệt đủ D1–D3 vẫn không giao chuyến mới trên tuyến đó. Được giao tuyến khác nếu đủ điều kiện |
| Bản chính sách của nhiệm vụ | Gắn tại lần giao đầu theo dự án | Giữ xuyên suốt nhận, chuyển Crew, thực hiện, làm lại trong cùng nhiệm vụ và đồng bộ. Lưu lịch sử sau khi đóng | Khi còn task có thể dùng V1, thử phát hành V2 bị chặn. Sau khi task cũ đóng, V2 mới được phát hành và chỉ áp dụng cho giao mới |

**PROPOSED** · Hai lệnh giao việc xung đột trên cùng tuyến chỉ được ghi thành công một lần. Chuyển người và làm lại không tạo khoảng trống giữa hai lần giữ tuyến. PM chỉ được phát hành phiên bản mới khi không còn task Crew có thể dùng revision hiện hành, kể cả chờ đồng bộ. Việc tuyến đang bị giữ là điều kiện riêng và không tự mở tuyến.

#### Bộ dữ liệu dùng chung để đối soát GPS

| Căn cứ đo | Ở Mobile | Ở BE và Web |
|---|---|---|
| Sai số của lần lấy GPS điện thoại | Lấy điểm mới, có sai số hợp lệ ≤60 m. Thiếu hoặc quá 60 m thì giữ nháp, lấy lại. Luôn cho chụp | Kiểm lại tọa độ, sai số và thời điểm gốc. Không dùng vị trí khi tải lên, không cộng sai số vào bán kính |
| Reporter và phát hiện mới của Crew | Cách tim tuyến ≤60 m và giữa hai mặt cắt đầu cuối. Tính đến đoạn gần nhất, không chỉ các đỉnh | Supervisor không điều phối Reporter ngoài vùng. Hiện lý do, khoảng cách và lựa chọn đổi dự án hoặc yêu cầu bổ sung trên cùng báo cáo. Phát hiện mới của Crew ngoài tuyến thì bỏ qua |
| Ảnh hoàn công NORMAL | Gắn mã lỗi và lần thi công. Đến 60 m cho nộp. Trên 60 đến hết 120 m cảnh báo và cho nộp. Trên 120 m chỉ lưu nháp, không đưa vào hàng gửi | Kiểm từng ảnh, hiển thị số mét và cảnh báo cho PM. Ảnh sai phạm vi không đủ điều kiện đóng gói. Không tự đổi ảnh sang lỗi gần hơn hoặc sinh lỗi mới |
| Fast Track | Giữ vị trí tham chiếu lỗi, lấy GPS ở bước trước sửa. Ảnh xác nhận sau sửa gắn đúng lần làm, không đòi GPS lần hai | Không áp quy tắc ảnh sau NORMAL cho Fast Track. Phát hiện mới ngoài vòng lỗi gốc vẫn phải kiểm điều kiện thuộc tuyến trước khi tạo riêng |

**Điểm BE dễ sửa nhầm** · [FieldLocationComparison.cs](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Inspections/FieldLocationComparison.cs#L15-L65) dùng ngưỡng 100 m và có cả bằng chứng đo lẫn ảnh sửa. Không thay mọi giá trị 100 bằng 60. Phân biệt chất lượng tọa độ, khoảng cách tới tim tuyến, khoảng cách tới lỗi và mục đích ảnh. Không đổi bán kính gợi ý trùng hoặc phép kiểm GPS Drone. Cùng dùng phiên bản hình học, đơn vị mét, quy tắc biên và khoảng cách chưa làm tròn. Ảnh NORMAL cách lỗi 80 m có thể được nộp với cảnh báo, trong khi Reporter cách tim tuyến 80 m phải bị chặn.

#### Điều kiện nghiệm thu trước khi ghép bản chạy

| Việc thử chung | Bằng chứng cần giữ | Ca dự kiến trong RP5 |
|---|---|---|
| Dùng nháp thiếu một dòng khi chưa có bản hợp lệ. Thử tạo từ mọi màn và API. Phát hành bản đủ, quay lại. Sau đó phát hành V2 đồng thời với giao việc | Báo đúng loại thiếu, không tạo khi chưa đủ. Sau đó chỉ tạo một lần. Khi giao, ghi nguyên một phiên bản theo thứ tự BE xử lý, không trộn hai bản | 23, 24, 30, 45 |
| A nhận trùng lúc chuyển B, tắt mạng khi nhận, khởi động lại và gửi dữ liệu từ máy cũ | Một biên nhận đúng người, đúng số lượt. Không nhận offline, không chuyển sau nhận. Hồ sơ bị từ chối không ảnh hưởng kho | 36, 49–54 |
| Đo ở giờ 25, xét từng loại, hết hạn trong lúc offline, gửi lại kết quả và thử ảnh thiếu | Hạn trên ba phía khớp với hạn dùng để gửi thông báo. PM thấy đúng m³ một lần. Giữ ảnh khi cần đối soát | 25–29, 31–35, 45, 48 |
| Khảo sát 0 lỗi, R17 có kết quả âm, hai lỗi cùng báo cáo, lần giao cũ về muộn | Chuyến độc lập không tự đóng Case. K17 có nguồn đúng điểm. Một thông báo cuối, heatmap không nhân theo nguồn | 11–18, 46 |
| Supervisor trả một dòng trước thi công, PM trả một dòng sau thi công, giao chồng trong lúc chờ nghiệm thu | Bản cũ không giao được. Sau sửa chỉ làm lại dòng bị trả. Mã nhiệm vụ giữ tuyến tồn tại đến xác nhận cuối. Thử cả lối gọi cũ | 30, 37–42, 55 |
| Kiểm biên 60 m, 60,01 m, 120 m, 120,01 m, hai đầu tuyến và GPS thiếu sai số | Cùng dữ liệu cho kết quả đồng nhất cả lúc offline và gửi trực tiếp. Lưu điểm gốc, loại bằng chứng, khoảng cách và lý do | 05–10, 22, 43, 47 |
| Thử lại tải, nộp lại chặng 3, bổ sung 100 m, AI bản cũ trả muộn | Giữ chặng tốt, chỉ xử lý thay đổi, không tính trùng độ phủ hay tự sinh lỗi | 01–04, 14–16 |

**Tạo lại database trong đợt cập nhật · TARGET_CONFIRMED về phạm vi, PROPOSED về cách triển khai**

- **Danh mục và phiên bản.** Khởi tạo sáu mã FT95. PM phát hành một phiên bản đầy đủ trước khi giao Crew. Dùng dự án khác với chính sách trống để kiểm nhánh chặn. Không đưa ngưỡng demo vào dữ liệu vận hành.
- **Dữ liệu trước khi khởi tạo lại.** Không yêu cầu backfill công việc cũ. Sao lưu, thử phục hồi tách biệt, ngăn ứng dụng phát lại dữ liệu cũ. Bảo toàn lịch sử chính sách V1/V2, lần giao và kết quả sau khi khởi tạo. Không hiểu việc tạo lại database là xóa cả kho ảnh.
- **Phát hành đồng bộ.** Mỗi lần tạo lại dữ liệu, phát hành mã môi trường và đợt dữ liệu mới cho hai client. Kiểm phiên đăng nhập, bộ nhớ đệm, hàng đợi, dữ liệu mẫu, quyền và luồng E2E. Chỉ công bố kết quả có bằng chứng của đúng lần chạy. Chưa thực hiện thao tác database trong đợt rà tài liệu.

**Hai quyết định của trưởng nhóm · TARGET_CONFIRMED**

| Nội dung | Quyết định | Hệ quả |
|---|---|---|
| Danh mục | Cố định theo sáu nhãn của mô hình hiện tại. Supervisor chỉ có quyền đọc | API và UI cùng ngăn thao tác ghi. Thay mô hình là một thay đổi kỹ thuật riêng cần rà lại ánh xạ |
| Chính sách | Một chính sách dự án có nhiều phiên bản. Mỗi việc Crew giữ bản có hiệu lực khi giao đầu | Khóa tạo/chỉnh/phát hành khi còn nhiệm vụ Crew có thể dùng revision, kể cả chờ đồng bộ. Không tự nâng phiên bản khi nhận hoặc đồng bộ |

**Phạm vi bàn giao** · Có thể dùng tài liệu này để sửa RP3–RP6 và chia việc theo [mục 10](#parallel). Nhóm BE và FE cần thống nhất các đề xuất kỹ thuật ở trên trước khi ghi dữ liệu thật. Mục 12 và 13 là bản hướng dẫn và tiêu chí kiểm thử, chưa xác nhận đã sửa hoặc chạy thành công luồng mới.

<a id="ft-six"></a>
## 13. Sáu nhãn AI và chính sách Fast Track của dự án

**Kết luận cho trưởng nhóm** · FT95 có 6 nhãn. Năm nhãn mô tả dấu hiệu hư hỏng, một nhãn mô tả chỗ từng được vá. Xét Fast Track có điều kiện cho **nứt dọc, nứt ngang và ổ gà nhỏ**. PM cấu hình chính sách dự án. Các ngưỡng và checklist ví dụ chỉ dùng kiểm thử.

### 13.1. Đã kiểm tra những gì

**CURRENT_VERIFIED** · Kho BE tham chiếu mô hình tại `1d101f5b`. Đã đọc trường `names` trong [trọng số FT95](https://github.com/khoa025ne/roadguard-ai-engine/blob/1d101f5bd97c9c0041f98b7b9f2e0c724e11c21f/weights/trained/RoadGuard_YOLO11_UAVPDD2023_FT95_v1.pt), đối chiếu chỉ số 0–5 với [danh sách worker](https://github.com/khoa025ne/roadguard-ai-engine/blob/1d101f5bd97c9c0041f98b7b9f2e0c724e11c21f/src/api/be_worker_contract.py#L17), [kiểm tra khi nạp mô hình](https://github.com/khoa025ne/roadguard-ai-engine/blob/1d101f5bd97c9c0041f98b7b9f2e0c724e11c21f/src/api/be_worker_runner.py#L173-L177) và [hợp đồng BE](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Services/Implementations/Processing/Worker/AiWorkerWireContract.cs#L31). Sáu tên và thứ tự khớp sau khi chuẩn hóa chữ hoa, chữ thường. SHA-256 của trọng số là `bc14e1f0378310640d0e04583982ebb377475211d6d42837f2db494e32ed95a0`.

[Khâu giao xử lý AI](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Repositories/Implementations/Processing/AiVideoWorkRepository.cs#L342-L346) yêu cầu sáu ánh xạ hoạt động riêng biệt. Mã BE trong bảng dưới lấy từ [hợp đồng ánh xạ](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/contracts/ai/worker-v1.md#L108-L124) và [dữ liệu khởi tạo cho mô hình thật](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.API/Extensions/HandoffBootstrap.cs#L169-L174). **UNKNOWN** · Chưa xác minh trọng số đang chạy và dữ liệu danh mục trên máy chủ triển khai. Không dùng số dòng dữ liệu mẫu để kết luận số nhãn của AI.

**TARGET_CONFIRMED** · Cố định danh mục. Supervisor chỉ xem, không được thêm, xóa, đổi tên, mô tả, mã hoặc bật/tắt loại. PM thiết lập quy tắc trên sáu dòng có sẵn. Crew chọn loại phù hợp khi ghi nhận. Khung hình do AI trả về chỉ là đề xuất. PM xem ảnh, đối chiếu nguồn và xác nhận lỗi thực tế. Giữ nguồn riêng khi nhiều ảnh cùng chỉ một vị trí. Vùng vá còn tốt không làm tăng số lỗi trên bản đồ mật độ.

### 13.2. Bảng đề xuất cho mặt đường bê tông xi măng có khe nối

**TARGET_CONFIRMED** · Có xét ổ gà nhỏ, phải đạt đủ bốn giới hạn và checklist. **PROPOSED** · Ngưỡng minh họa và nội dung checklist cụ thể dưới đây phục vụ xây dựng, kiểm thử phần mềm. Không suy ra kích thước hoặc mức độ an toàn từ độ tin cậy AI.

| ID và nhãn worker | Mã BE đối chiếu | Crew kiểm tra tại chỗ | Đề xuất xử lý |
|---|---|---|---|
| 0 · `alligator crack` · Nứt lưới, mai rùa | `ALLIGATOR_CRACK` | Ảnh toàn tấm và cận cảnh, diện tích vùng nứt (m²), vị trí mép và khe, bong bật, lún hoặc chuyển động | **Chuyển PM đánh giá.** Xác minh dạng nứt trên bê tông. Không tự chia lưới thành nhiều vết nhỏ để đạt ngưỡng. Nếu cần sửa, lập NORMAL |
| 1 · `longitudinal crack` · Nứt dọc | `LONGITUDINAL_CRACK` | Chiều dài (m), độ mở lớn nhất (mm), tình trạng hai mép, chênh cao, dấu hiệu chuyển động, tình trạng trám cũ | **Có thể xét Fast Track** nếu là vết đơn, đạt mọi điều kiện bên dưới và thuộc phương án trám kín đã được dự án cho phép. Nếu không cần can thiệp thì theo dõi |
| 2 · `oblique crack` · Nứt xiên | `OBLIQUE_CRACK` | Chiều dài, độ mở lớn nhất, hai đầu vết nứt so với góc tấm và khe, chênh cao và bong mép | **Chuyển PM đánh giá.** Cần phân biệt nứt góc hoặc tách tấm. Không tự chuyển thành nứt dọc hay ngang theo góc AI |
| 3 · `pothole` · Ổ gà | `POTHOLE` | Dài, rộng, sâu, m³ do máy tính, ảnh và từng mục kỹ thuật | **Xét Fast Track có điều kiện.** Đạt đồng thời cả bốn giới hạn của PM và mọi mục kỹ thuật mới được sửa nhanh. Thiếu hoặc vượt thì ghi nhận cho PM, không tự sửa |
| 4 · `repair` · Vùng đã vá | `REPAIR_PATCH` | Ảnh vùng vá, tình trạng mép và dấu hiệu hư hỏng hiện tại | **Chỉ quan sát.** Vùng vá tốt không sinh việc. Nếu có hư hỏng mới, giữ ảnh nguồn và xác minh theo loại hư hỏng thực tế trong danh mục. Không tạo thêm loại thứ bảy |
| 5 · `transverse crack` · Nứt ngang | `TRANSVERSE_CRACK` | Như nứt dọc, thêm phân biệt khe nối thiết kế với vết nứt và kiểm tra dịch chuyển giữa hai phía | **Có thể xét Fast Track** theo cùng tiêu chí với nứt dọc. Khe thiết kế không tự trở thành lỗi. Có chuyển động hoặc chưa xác định thì chuyển PM |

#### Căn cứ và giới hạn áp dụng

- **Việt Nam.** [Quyết định 1067/QĐ-CĐBVN ngày 21/08/2026, Điều 1](https://thuvienphapluat.vn/van-ban/Giao-thong-Van-tai/Quyet-dinh-1067-QD-CDBVN-2026-huy-bo-Tieu-chuan-co-so-thi-cong-721404.aspx?tab=4) hủy TCCS 12:2016/TCĐBVN và dẫn quyết định công bố **TCVN 14659:2026** về thi công, nghiệm thu sửa chữa mặt đường bê tông xi măng thông thường có khe nối. Chưa xác minh được toàn văn điều khoản kỹ thuật của TCVN mới hoặc hồ sơ áp dụng của dự án. Không lấy ngưỡng từ tài liệu cũ để mặc định cho công trường.
- **Sàng lọc mức độ.** [FHWA LTPP, chương 2, JCP 3 và JCP 4](https://www.fhwa.dot.gov/publications/research/infrastructure/pavements/ltpp/13092/002.cfm) xếp vết nứt dọc hoặc ngang đo được dưới 3 mm, không bong mép và không có chênh cao đo được vào nhóm nhẹ. Tài liệu còn xét vết đã trám tốt không đo được độ mở. RoadGuard đề xuất chỉ theo dõi trường hợp đã trám tốt. **Mốc dưới 3 mm chỉ dùng để thử sàng lọc.** Không ghi vào RP3 như ngưỡng cho phép thi công tại Việt Nam.
- **Nhu cầu xử lý.** [FHWA về lựa chọn biện pháp](https://www.fhwa.dot.gov/Pavement/concrete/full2.cfm) nêu trường hợp nứt chân tóc khít, nông có thể không cần can thiệp. [FHWA về sửa chữa một phần chiều sâu](https://www.fhwa.dot.gov/pavement/concrete/repair01.cfm) giới hạn kỹ thuật này trong phần trên của tấm, tối đa một phần ba bề dày. Không suy ra rằng mọi ổ gà nông đều đủ điều kiện sửa nhanh.

#### Điều kiện để Mobile hiển thị “Bắt đầu sửa nhanh”

1. Crew đã nhận online, tải đủ dữ liệu của đúng nhiệm vụ. Tuyến, vị trí, bảo hành, thời hạn nhiệm vụ và bản chính sách gắn lúc giao đều hợp lệ. Lỗi mới phải thuộc tuyến theo [quy tắc GPS](#gps). Lỗi đã nằm trong phương án NORMAL được thực hiện theo phương án đã duyệt.
2. **Phân loại trước khi xét.** Với ổ gà nhỏ, dùng quy tắc tại [mục 14](#pothole-gate). Với nứt dọc hoặc ngang, chỉ thử sàng lọc độ mở lớn hơn 0 và dưới 3,00 mm cho vết đơn, không bong mép, không có chênh cao đo được, không dấu hiệu chuyển động, bơm nước hoặc bùn, vỡ góc hay nứt lưới. Không rõ một điều kiện thì giữ bằng chứng để PM đánh giá.
3. Chính sách cho phép đúng biện pháp, có chỉ dẫn kỹ thuật đã được dự án chấp thuận, đủ điều kiện an toàn và xác định thực sự cần xử lý. Trước khi đủ căn cứ, mặc định tắt sửa nhanh ngoài hiện trường. Vết đã trám tốt hoặc không cần sửa chỉ ghi nhận theo dõi. Ngưỡng thử nghiệm không tự mở quyền thi công.
4. Khi đạt đủ, chụp ảnh trước có GPS, sửa theo chỉ dẫn, bấm hoàn thành rồi chụp ảnh sau theo cùng mã lỗi. Không cần lệnh sửa Fast Track tạo trước hoặc xin PM duyệt từng lỗi tại chỗ. Thiếu thông tin thì lưu gửi PM. Kết quả đồng bộ đủ được PM hậu kiểm từng dòng. Yêu cầu thi công lại chuyển cùng lỗi sang NORMAL. Supervisor chỉ xem Fast Track.

**FE và BE** · Dùng trường riêng cho “Độ mở lớn nhất (mm)” và “Chiều dài (m)”. Các câu hỏi kiểm tra có lựa chọn “Có”, “Không”, “Chưa xác định”. Chưa xác định không được mặc định thành an toàn. Chỉ hiện và tính m³ khi công thức của loại đó có ý nghĩa. Giữ giá trị gốc cùng đơn vị và so trước khi làm tròn. Tách tổng chiều dài, diện tích và thể tích trên màn PM. Không cộng lẫn các đại lượng. Mọi ví dụ m³ trong tài liệu chỉ kiểm tra phép tính và gửi lặp.

### 13.3. Dòng thời gian áp dụng chính sách

**TARGET_CONFIRMED** · PM tạo, duyệt và phát hành một chính sách chung cho dự án. Mỗi thời điểm chỉ có một bản dùng cho giao mới. Một bản bao quát cả sáu nhãn, kể cả dòng chỉ quan sát hoặc không cho sửa nhanh. Kiểm trước tạo và giao mọi nhiệm vụ Crew. Quyền phát hành policy và khóa tuyến là hai điều kiện riêng. Tuyến có thể đã rảnh nhưng policy vẫn bị khóa nếu còn task Crew có thể dùng revision. Ngược lại, policy có thể phát hành sau khi không còn task dùng revision, nhưng tuyến vẫn bị khóa tới khi điều kiện NORMAL được Supervisor xác nhận.

| Thời điểm | Sự kiện | Bản áp dụng |
|---|---|---|
| 06:45 | PM phát hành V1 đầy đủ | Việc giao mới dùng V1 |
| 07:00 | PM giao T1 cho A trên tuyến X | T1 giữ V1 từ lúc BE ghi nhận giao thành công |
| 08:30 | Tạo T2 trên tuyến Y, chưa giao | Có V1 hợp lệ để tạo. Chưa gắn phiên bản giao |
| 09:00 | PM thử phát hành V2 khi T1 vẫn chưa kết thúc | BE chặn vì T1 còn có thể dùng V1. V1 tiếp tục áp dụng cho T1 |
| 09:05 | T1 chưa nhận, PM xác nhận liên hệ và đổi A sang B một lần | Vẫn là T1 và V1. B chỉ nhận, A mất quyền |
| 09:10 | B nhận T1 online rồi phát hiện thêm lỗi lúc offline | Tải V1, đối chiếu từng lỗi bằng V1, kể cả lỗi mới |
| 09:15 | PM giao T2 lần đầu trên tuyến Y đang trống | T2 dùng V1 vì V2 chưa được phát hành; policy lock vẫn áp dụng theo V1 |
| 16:00 | T1 đóng xong, PM phát hành V2 rồi giao T3 | T1 và T2 vẫn đối soát V1. T3 dùng V2. Không revision nào bị sửa đè |

Nếu T1 đã được A nhận lúc 07:00 thì không được đổi sang B. A tiếp tục dùng V1. Hết hạn thực sự của nhiệm vụ, chính sách hoặc bảo hành vẫn dừng quyền bắt đầu sửa nhanh mới theo [mục 11.2](#ft-window). Không tự chuyển việc cũ sang V2 để kéo dài hạn. Nếu giao và phát hành được gửi cùng lúc, giao dịch nào ghi nhận trước quyết định revision. Nếu task đã pin V1 thì lệnh phát hành V2 phải chờ hoặc bị từ chối theo policy lock.

### 13.4. Những chỗ triển khai đang khác với quyết định

| Thành phần | Bằng chứng hoặc tình huống | Việc cần giao cho nhóm |
|---|---|---|
| BE và Web của Supervisor | [Controller quản trị](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.API/Controllers/DefectTypeAdministrationController.cs#L17-L36) có GET, POST, PUT. [Service](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/355e70daf2a347d752fe239c65403ea6c8379d02/RoadGuardSystem.Services/Implementations/Defects/DefectTypeAdminService.cs#L12-L19) cho phép Supervisor. Web có [tab danh mục](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28sup%29/system-control/DefectCatalogTab.tsx) và [màn quản trị](https://github.com/tungnvse182691/FE_Drone_Web/blob/39f8ec87b46c5bc1cb57cdd693445879765c8f21/src/pages/%28sup%29/system-control/DefectTypeAdminPanel.tsx) | Bỏ thao tác ghi trên Web, từ chối ghi ở BE kể cả cập nhật trạng thái hoạt động. Giữ tra cứu. Chưa thấy DELETE trong controller này. Không xóa dữ liệu cũ |
| PM và BE | Bản ghi hiện mang một mã loại. Nếu phát hành từng dòng độc lập, một nhiệm vụ có thể lấy lẫn nhiều phiên bản | Một màn chính sách dự án, sáu dòng cố định. Lưu nháp riêng, kiểm đủ mã và phát hành trọn phiên bản. Lưu lịch sử người duyệt, thời điểm, phạm vi và chỉ dẫn. Không sửa trực tiếp bản đã phát hành |
| BE và Mobile | Một máy có thể chứa T1 dùng V1 và T2 dùng V2 | Lưu mã bản theo nhiệm vụ. Chuyển Crew chỉ đổi phân công. Nhận và tải lại theo mã việc. BE kiểm lại bản gắn sẵn, quyền người gửi và thời điểm thực hiện. Không tin phiên bản do máy tự chọn |
| QA và người soạn RP | Dễ nhầm nhãn AI thành lỗi, ngưỡng phân loại thành quyền sửa, hoặc giờ nhận thành giờ áp dụng | RP3 sửa BR-30/31, FR-32/33, Tables 25b, 26, 29. RP4 sửa ADR-04, ERD 10E/10H, SD16/18/19/21. RP5 kiểm TC-RG-23…26 và 45. RP6 minh họa V1/V2, bảng sáu dòng và lý do không đủ điều kiện. RP7 chỉ báo cáo kết quả có bằng chứng |

**Ca con cần chạy trước khi nghiệm thu · PROPOSED** · Các ca này bổ sung dữ liệu cho ma trận RP5, chưa được thực thi.

| Ca gốc | Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|
| 23–24 | Supervisor thử tạo, đổi tên, tắt mã qua Web và API. PM có nháp gồm sáu dòng nhưng trùng một mã, thiếu một mã khác | Supervisor chỉ xem. Bản trùng mã không được phát hành. Khi chưa có bản hợp lệ, chặn tạo và giao ở cả bốn loại việc |
| 23, 45 | T1 giao trước V2, nhận sau V2. T2 tạo trước và giao sau V2. T1 đổi người trước nhận, mất mạng và gửi lại hai lần | T1 luôn V1, T2 dùng V2, không cộng trùng. Bản mới không nhả tuyến và không đặt lại lượt đổi |
| 25–26 | Nứt dọc và ngang lần lượt 2,99 / 3,00 / 3,01 mm trong bộ thử. Thử thêm thiếu số đo, bong mép, chênh cao hoặc chưa rõ chuyển động | Chỉ 2,99 mm có thể qua bước độ mở. Còn phải đạt mọi điều kiện khác. Không ép nhập sâu hay m³. Không làm tròn trước so sánh |
| 25–26 | Vùng vá tốt, vết đã trám tốt, nứt xiên sát góc, nứt lưới nhiều nhánh. Thử thêm ổ gà thể tích nhỏ nhưng quá sâu | Không tự sửa nhanh những trường hợp này. Vùng vá tốt không tạo lỗi. Ổ gà không đạt độ sâu vẫn phải báo PM dù đạt thể tích |
| 45 | V1 hết hiệu lực thật khi T1 còn hạn. V2 vẫn hiệu lực. Có ảnh và số đo lúc V1 còn hạn | Không mở lần sửa mới bằng V2 cho T1. Bảo toàn và đối chiếu hồ sơ theo thời điểm thực hiện |

**Phạm vi xác nhận** · Đã đối chiếu nhãn và mã nguồn tĩnh. Bảng kỹ thuật là đề xuất phục vụ thiết kế và kiểm thử. Chưa chạy suy luận trên video mới, chưa xác nhận cấu hình triển khai và chưa thay đổi mã nguồn hoặc báo cáo gốc.

<a id="pothole-gate"></a>
## 14. Ổ gà nhỏ · Nội dung cập nhật cuối để sửa RP1–RP7

**Đã chốt** · PM đặt riêng bốn giá trị tối đa trong chính sách dự án. Với từng ổ gà, phải đạt cả chiều dài, chiều rộng, độ sâu, thể tích và toàn bộ checklist kỹ thuật. Một chỉ tiêu vượt ngưỡng thì thể tích nhỏ cũng không bù được. Thiếu thông tin thì giữ bằng chứng, hoàn thiện tại chỗ trước khi chốt hoặc gửi PM đánh giá. Đã sửa nhanh nhưng PM yêu cầu làm lại thì chuyển cùng mã lỗi sang NORMAL. Tách tình huống này khỏi trường hợp mới đo và chưa thi công.

**Đề xuất trình duyệt** · Xét có điều kiện cho nứt dọc, nứt ngang và ổ gà nhỏ theo bảng 13.2. Quy tắc bốn kích thước chỉ dành cho ổ gà. Có sáu nhãn mô hình, không thêm một nhãn AI riêng cho “ổ gà nhỏ”. “Nhỏ” là kết quả đánh giá ở hiện trường. Sử dụng cùng tiêu chí dù nguồn ban đầu là Reporter, AI đã được PM xác nhận hay Crew.

| Tài liệu và vị trí | Cần thay hoặc bổ sung | Cách tự kiểm tra |
|---|---|---|
| RP1 mục 3, Table 4, Figure 1 và RP2 kế hoạch | Thêm vào phạm vi thay đổi việc Crew đo tại chỗ, áp dụng chính sách khi mất mạng và PM hậu kiểm. Dùng luồng dữ liệu chính sách, số đo, bằng chứng trong Context. RP2 tách việc Web cấu hình, Mobile tính, BE đối soát và kiểm thử chéo | Giữ nội dung đăng ký và lịch sử. Ghi rõ phần mở rộng, chưa đưa ngày dự kiến thành việc đã hoàn thành |
| RP3 mục 3 Table 4, BR-30/31, UC-27/28 và FR-32/33 | Thay câu mô tả ngưỡng chung bằng yêu cầu dưới bảng. Cập nhật Tables 25b, 26, 29, 31 theo đối tượng, trường đo, kết quả và liên kết truy vết. Bổ sung lỗi thiếu giới hạn khi phát hành và trường hợp chưa rõ checklist tại hiện trường | Ma trận phải đi được từ BR đến FR, UI và ca kiểm thử. Không có bước lập lệnh Fast Track trước khi đo |
| RP3 UI-10, 16, 17, 18, 24–25 và hình liên quan | PM cấu hình bốn giới hạn, checklist, hướng dẫn và bản áp dụng. Crew xem bản giao, nhập ba kích thước, đọc m³ và lý do từng tiêu chí. Khi đạt mới cho chụp trước để sửa ngay. Sau sửa bấm hoàn thành, chụp ảnh xác nhận. PM thấy số đo và ảnh của từng lỗi, Sup chỉ xem Fast Track | Thử khi tắt mạng, khi có lỗi mới và khi đang làm NORMAL. Kiểm tra không lấy GPS ảnh sau cho Fast Track. Không bổ sung màn hình trùng chức năng |
| RP4 ADR-04 Table 6, ERD 10E/10H, SD16/18/19/21, Table 12D | Ghi phiên bản lúc giao, định danh lỗi, giới hạn, số đo gốc, đơn vị, kết quả từng mục checklist, thời gian, mã lý do và ảnh. Thể hiện tính trên máy, đồng bộ sau, BE tính lại cùng phiên bản. Lỗi cũ gửi lặp không tăng khối lượng | So từng nhánh với RP3. Không vẽ cuộc gọi xin phép PM khi mất mạng. Cập nhật hình, nguồn Draw.io, liên kết và chú thích cùng phiên bản |
| RP5 Test Cases dòng 276–278, TC-RG-26…28 và Unit Test | Dùng các bộ dữ liệu bên dưới làm ca con. Ở workbook Unit Test thêm từ Function30 nếu còn trống, cập nhật Functions, Statistics và công thức. Tách tính toán khỏi kiểm tra quyền và hiệu lực | Không ghi đè Function27–29. Giữ trạng thái chưa chạy cho tới khi có log, commit và kết quả thực |
| RP6 mục 3.4 trang 17–18 | Thêm hai lượt thao tác với cùng phiên bản. Một lượt đủ, một lượt thể tích đạt nhưng độ sâu vượt. Cho thấy màn trước sửa, xác nhận sau sửa và kết quả PM hậu kiểm | Chụp đúng build, dùng chú thích dữ liệu thử và ghi điều kiện mạng. Nếu chưa có ảnh thì ghi chờ minh chứng |
| RP7 phần phạm vi, kết quả và hạn chế | Truy vết sang RP3–RP6. Phân biệt số khung AI, số lỗi thực, số lỗi đủ điều kiện, số đã sửa và số PM chấp nhận. Ghi riêng kết quả đối soát offline | Chưa có bằng chứng thì không công bố tỷ lệ đạt hoặc ghi ngưỡng thử như tiêu chuẩn áp dụng |

### 14.1. Câu tiếng Anh để ghép vào RP3

- **BR-31** · A pothole is eligible for Fast Track only if its measured length, width, depth and calculated volume each meet the corresponding project limit and every mandatory technical check passes. Missing or inconclusive checks prevent immediate repair.
- **FR-32** · The PM shall configure all four pothole limits, the mandatory checklist and the applicable work instructions before publishing the complete project policy. The system shall preserve the revision assigned to each task at its first dispatch.
- **FR-33** · The mobile application shall evaluate each assigned or newly discovered in-scope defect locally, display the result of each check and retain the measurements and evidence for synchronization. The server shall recompute eligibility against the assigned revision and flag discrepancies for review.

### 14.2. Mẫu đối chiếu giữa người làm báo cáo và nhóm phát triển

Đề xuất nhập số nguyên dương theo mm, lấy cạnh lớn hơn làm chiều dài. So sánh từng đại lượng bằng phép ≤. Tính thể tích quy ước theo khối hộp bằng tích ba kích thước chia 1.000.000.000. Giữ đủ độ chính xác trước so sánh. Thể tích này phục vụ sàng lọc theo chính sách, không thay thế khối lượng nghiệm thu thực tế.

**Chỉ dùng trong kiểm thử** · Giả sử các trần lần lượt là 500, 300, 40 mm và 0,006000000 m³. Riêng V_ONLY hạ trần thể tích xuống 0,005999999 m³ để kiểm độc lập. Các mục checklist đều đạt trừ hai dòng cuối. Không lấy dữ liệu này làm định mức thi công.

| Ca | Dài × rộng × sâu, mm | m³ tính được | Kỳ vọng |
|---|---|---|---|
| BOUNDARY | 500 × 300 × 40 | 0.006000000 | Đạt đúng biên |
| L_ONLY | 501 × 100 × 10 | 0.000501000 | Vượt chiều dài |
| W_ONLY | 400 × 301 × 10 | 0.001204000 | Vượt chiều rộng |
| H_ONLY | 200 × 100 × 41 | 0.000820000 | Vượt độ sâu |
| V_ONLY | 500 × 300 × 40 | 0.006000000 | Vượt thể tích |
| ZERO | 0 × 100 × 10 | — | Dữ liệu không hợp lệ |
| MISSING | 200 × 100 × thiếu | — | Dữ liệu không hợp lệ |
| CHECK_NO | 200 × 100 × 10 | 0.000200000 | Một mục không đạt |
| CHECK_UNKNOWN | 200 × 100 × 10 | 0.000200000 | Một mục chưa xác định |

**Truy vết sang tài liệu tích hợp** · W02–W06 đọc, lập, phát hành và lấy lại chính sách. W19–W23 tạo việc, giao, chuyển và hậu kiểm. M03 nhận online, M05 tải dữ liệu, M06–M10 xử lý bằng chứng, đồng bộ và kết thúc theo loại việc. W24–W31 xử lý kế hoạch và gói NORMAL. Mã W và M chỉ dùng đối chiếu nội bộ, không tự thêm vào mã FR trong báo cáo.

**Trước khi xuất** · Giữ Template v2 và hướng dẫn SEP490 của từng RP. Đối chiếu caption, số hình và trang sau khi dàn lại Word. Dùng nguồn Draw.io chỉnh sửa được, kiểm ảnh trắng đen ở kích thước in, không để dây, chữ và hộp đè nhau. Dùng Activity Diagram với swimlane cho luồng nghiệp vụ và State Machine cho vòng đời. Giữ quy ước dự án đã chốt về nút đầu, cuối và cách tách điều kiện. Bản cập nhật phải có nguồn xem hoặc sửa hình và giữ một phiên bản liền trước.

<a id="api-db-rc4"></a>
## 15. Đường dẫn kế thừa và dữ liệu kiểm thử

**Phạm vi đã chốt** · Tổ chức API theo tài nguyên ngay dưới `/api/v1`. Tận dụng chức năng đã có. Cho phép dựng lại database của môi trường được xác định cho đợt cập nhật. Không yêu cầu chuyển dữ liệu nghiệp vụ từ bản cũ. Đây là quyền thực hiện khi cập nhật. Chưa có bằng chứng chạy, xóa hoặc phục hồi database.

| Tài liệu | Mục cần kiểm lại | Sửa như thế nào |
|---|---|---|
| RP1 và RP2 | Phạm vi, kế hoạch và rủi ro | RP1 giữ mô tả nghiệp vụ, không đưa route vào Context. RP2 thêm mốc kiểm sao lưu, dựng DB sạch, seed, phục hồi thử và kiểm máy còn dữ liệu offline. Giữ mốc cũ đã có bằng chứng |
| RP3 | BR, ngoại lệ, App offline, quyền PM/Sup | Giữ nguyên quy tắc nghiệp vụ trong cùng đợt dữ liệu. Thêm trường hợp thiết bị dùng dữ liệu trước khi dựng lại. Người dùng phải tải lại đúng hồ sơ, hàng đợi cũ được cách ly. Không gộp thao tác reset kỹ thuật vào quyền quản trị của Supervisor |
| RP4 | ADR, ERD, trình tự W01, W10–11, W14, W24–31 và Tables 12A–G | Đối chiếu ma trận BE mục 4. W01 dùng danh mục chung. W11 cần evidenceIds, không đưa resultIds vào DTO. W14 đọc kho theo tuyến. W24/W25 dùng submissions cho nhiều lỗi. ERD phải cho phép một gói nhiều lỗi. Phân biệt khóa chính DB với mã đợt dữ liệu. Ghi trạng thái thiết kế đề xuất cho endpoint chưa chạy |
| RP5 | Word, Test Cases và Unit Test | Giữ TC-RG-01…55. Ghi thêm điều kiện đầu vào, đợt dữ liệu, người dùng, commit và môi trường. Kiểm DB trống, khởi tạo lặp, hàng đợi cũ, replay, gói hai lỗi và API cũ. Không đổi số pass/fail trước khi chạy. Đánh dấu dữ liệu cũ là bằng chứng lịch sử |
| RP6 | Cài đặt, dữ liệu thử và phục hồi Mobile | Ghi rõ thao tác dành cho người vận hành. Sau thông báo thay DB, người dùng đăng nhập lại, làm mới dữ liệu và kiểm chính sách đã giao. Không yêu cầu Crew xóa ứng dụng hay xóa ảnh đang chờ |
| RP7 | Phiên bản và kết quả | Tổng hợp theo cùng commit và đợt dữ liệu. Phân biệt mock, test API, E2E và hiện trường. Không cộng số lượt chạy trước và sau khi tạo lại database như một phiên duy nhất |

**Kiểm tra cuối** · Tìm toàn bộ chuỗi đường dẫn cũ trong văn bản, hình, liên kết và phụ lục. Chỉ thay chỗ mô tả giao diện đích. Giữ nguyên tên class, route thực tế trong bằng chứng lịch sử. Đối chiếu đúng method, tham số, quyền, nội dung trả về và mã HTTP trước khi ghi đã triển khai.


## 14. Cổng đối soát DB trước khi sửa tài liệu và code

Các tài liệu RP phải phản ánh cùng một mô hình dữ liệu với BE. Không viết ERD hoặc test case theo tên trường cũ nếu trường đó bị đổi nullable, unique, FK, precision hoặc trạng thái.

| Mục cần đối soát trong RP | Phải ghi rõ |
|---|---|
| Khảo sát | Task cấp tuyến có thể kết thúc với 0 lỗi. Lỗi và kết quả nằm ở các dòng con, không bắt `DefectId` trên task khảo sát |
| Gói NORMAL | Một package có nhiều defect rows. `DefectId` nằm trên obligation/item/result, không dùng một lỗi đại diện. Supervisor trả cả proposal trước sửa, PM trả từng dòng sau thi công |
| Chính sách | Một revision dự án đủ đúng sáu mã cố định. PM cấu hình dài, rộng, sâu và checklist, volume do hệ thống tính. Task đã giao giữ revision cũ |
| Source routing | Gắn bằng `sourceResultId`, `pointId`, `caseId/reportId` và `localDefectId` trước mapping. GPS chỉ kiểm vị trí, không tự ghép lỗi |
| Crew transfer | Nhận online. Chuyển tối đa một lần trước khi nhận. B nhận toàn gói. Hồ sơ A sau chuyển không được làm nguồn hợp lệ |
| Evidence | Khảo sát/đo có ít nhất 3 ảnh mỗi lỗi. Sửa có 3 ảnh trước và 3 ảnh sau. Sau seal không nhận ảnh bổ sung |
| GPS và số đo | BE tính lại accuracy, distance và volume. 60 m là ngưỡng chất lượng đã chốt. Không cho FE tự quyết định giá trị cuối |
| Lịch sử | D1, D2, attempt, decision, evidence và policy revision là append-only. Rework tạo round mới, không sửa dòng đã chốt |
| Khóa tuyến | Giữ tới Supervisor xác nhận NORMAL. Late vẫn nhận và ghi trễ. Không giải phóng tuyến chỉ vì deadline hoặc đồng bộ muộn |

Mọi thay đổi DB phải đi cùng cập nhật RP4 ERD/sequence, RP5 test cases/unit tests và RP6 vận hành/khôi phục. Không ghi kết quả migration hoặc test live nếu chưa có log của đúng môi trường.
