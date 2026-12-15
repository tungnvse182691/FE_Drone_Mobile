# Web · B3 và B4 | RoadGuard · 14/12/2026

**Bản cập nhật cục bộ, chưa gửi.** B3 và phần B4 đã có kiểm thử BE cô lập. FE dùng hợp đồng dưới đây để dựng adapter và mock trước. Chỉ bật gọi thật sau khi môi trường API được xác nhận. Đọc hướng dẫn này, API-INDEX.md, openapi.yaml, ui-flow.yaml và test-cases.json trong gói. Các quy tắc mới dưới đây thay thế ví dụ cũ có nội dung khác.

> Codex Web hãy đọc và giữ AGENTS.md gốc. Thêm hoặc cập nhật đúng một khối RoadGuard B3/B4 dẫn tới bộ tài liệu trong repo Web. Xem git status, quyền hiện có và các màn đã có trước khi tách component. Dùng lớp gọi Web cookie có credentials, lấy CSRF từ /api/v1/auth/web/csrf và gửi X-CSRF-TOKEN khi ghi theo quy ước Web. Tạo adapter theo operationId, tách route cũ và đích B4. Giữ tính năng chưa tích hợp ở chế độ mock. Đừng suy quyền từ việc ẩn nút.

## B3 · Việc Web cần nhận cùng đợt này

- **Chính sách và giao việc.** W02/W03/W05 cho PM phát hành V2 khi việc cũ còn ghim V1. Thay kỳ vọng A01 cũ. W19/W20 đòi đủ bộ chính sách toàn dự án, thiếu thì chuyển sang cấu hình. Khi stale_policy, đọc lại revision rồi cho PM xác nhận. Giao nháp FIELD dùng đúng một trong hai dạng ở phần dưới. Chỉ đổi người một lần trước khi nhận, kể cả A đã từ chối. PM xác nhận đã liên hệ trên một popup. Không tạo trạng thái chờ gọi.
- **Hậu kiểm.** W22 hiển thị từng dòng đã đồng bộ và từng bộ ảnh, 3–5 ảnh khảo sát/đo/xác minh hoặc 3–5 trước + 3–5 sau khi sửa. Không cắt ảnh lịch sử. Dùng URL được BE cấp theo phiên, xử lý 404 hoặc hết quyền, không ghép link công khai. Hiện giờ thiết bị từ ảnh muộn nhất từng bộ Fast Track, tách khỏi timing.receivedAt. workLate chưa biết thì để trống. Trễ không có nghĩa từ chối hồ sơ.
- **Quyết định.** W23 chỉ PM, dùng version của đúng dòng. ACCEPT xác nhận, VERIFY_AGAIN cần lý do và trả sourceResultId + pointId để W19 mở FIELD khi tuyến rảnh. Không bổ sung vào bộ đã chốt. TO_NORMAL cần lý do, giữ mã lỗi, đưa vào kho cho đợt sau khi B4 đã nối. Supervisor chỉ xem Fast Track đã được PM chấp nhận. Không mở duyệt NORMAL theo từng kết quả vừa tải. Chờ M10 của B5.

## B4 · Supervisor điều phối Reporter

| Màn hình và sự kiện | Dữ liệu và hành động |
|---|---|
| routing · mở hàng chờ | W36 theo cursor. Dùng cặp caseId và reportId của dòng, kể cả khi nhiều báo cáo thuộc cùng Case. |
| Chọn một phản ánh | W07 lấy vị trí, accuracyMeters, sourceId, evaluationVersion và ETag. W41 chỉ dùng fileId từ photoFileIds của đúng dòng. Tải lại khi hết hạn, không giữ URL sau khi đổi người dùng. |
| Chọn tuyến trên bản đồ | Hiện khoảng cách tới tim tuyến, tình trạng hai đầu, dự án và lý do. Điểm có sai số hợp lệ, cách tim tuyến ≤60 m và trong hai đầu mới đủ điều kiện không gian. Dựa vào eligible của BE. Thiếu dữ liệu thì không mặc định 0 m. |
| Xác nhận | W08 gửi reportId, projectId, routeId, evaluationVersion. Ví dụ thông báo khi bị chặn “Điểm cách tim tuyến 82 m, vượt giới hạn 60 m. Hãy chọn tuyến khác hoặc yêu cầu bổ sung.” Nếu vượt mặt cắt, ghi đúng lý do dù cách tim chỉ 5 m. 412 thì tải lại W07. |
| Cần thông tin mới | W09 gửi reportId, reasonCode và message đã kiểm tra để Reporter đọc. Giữ lý do, ẩn hành động lặp khi chờ. Sau M14, W36 → W07 lấy đánh giá mới, không dùng phiên đánh giá trước bổ sung. |

## Màn Case đã chốt với trưởng nhóm

**Một màn hình, một lần chốt.** W37 mở W10 theo caseId. Hiển thị toàn bộ reports[] trong W10, không đếm từ một trang W37. Mỗi báo cáo là một nhóm. Tự mở nhóm thiếu điểm, thu gọn nhóm đủ. Khi mở ảnh bên cạnh thẻ, giữ bộ lọc, vị trí cuộn và lựa chọn PM trên màn hình.

| Ví dụ K17 | Nội dung hiển thị | Hành động |
|---|---|---|
| Đã xác minh 2/3 điểm | R17 · 1/1 liên quan D1. Mở R18 · 0/1 vì P2 còn chờ. | Xem ảnh và vị trí P2, chỉ rõ thiếu chứng cứ hay thiếu mã. |
| R19 · 1/1 | P3 cũng liên quan D1. | Cho mở xem. Không tạo D1 lần nữa. |
| P2 có chứng cứ dương nhưng chưa có mã | Hiện hai lựa chọn ngay trên thẻ. | **Gắn lỗi đã có** mở bộ chọn W14, lưu W15 LINK. **Tạo lỗi mới** nhập loại, mức, lý do và ảnh, lưu W15 CREATE. |
| Toàn Case đủ 3/3 | P1 và P3 cùng D1, P2 là D2. | Nút **Kết luận Case** dùng W11 một lần, chỉ gửi D1 và D2 một lần mỗi mã. |

**Hợp đồng tích hợp R3.** W10 có bốn mẫu standard, missingPoint, needsLink và groupedReady. Đọc reports[].points[] và ready của toàn Case. Mỗi evidenceRef chứa sourceId, fileId và evidenceId. Xem hồ sơ thi công ở W22. Khi point có evidenceRefs dùng từng cặp sourceId/fileId để mở W35. Khi tạo hoặc gắn ở thẻ phải lấy ETag kho W14 ngay cả khi chưa có mục nào, dùng sourceIds của đúng thẻ, evidenceFileIds thuộc nguồn đó, reason và Idempotency-Key. CREATE đặt targetDefectId=null, gửi classification. LINK phải có đích, không gửi classification. SPLIT dành cho nguồn đã gắn nhầm cần tách. Sau W15 tải lại W10 và W14, cập nhật W16. Không tự kích hoạt W11. Nếu 412 thì giữ dữ liệu nhập và yêu cầu xem lại phiên mới. Khi còn thiếu, khóa chốt cuối và chỉ rõ các điểm cần xử lý, vẫn cho yêu cầu thêm chứng cứ. Xác minh đủ 3/3 không có nghĩa là đã sửa xong 3 lỗi.

## B4 · PM xác minh, AI và bản đồ

1. **verify · DefectDetailVerify.** W37 lấy các điểm thuộc dự án. Giữ đủ caseId, reportId, pointId, version và ready. W19 FIELD cho nguồn Reporter gửi {caseId, reportId, pointId}. Xác minh lại do ảnh mờ của lần Crew trước gửi {sourceResultId, pointId}. Không gửi cả hai. W20 giao khi còn quyền và tuyến rảnh. W32 cho Drone phụ thuộc B6.
2. **Xem kết quả.** W22/W23 xử lý dòng Crew. W10 đọc ý nghĩa nghiệp vụ và evidenceIds của điểm đã được kiểm chứng. Không lấy fileId, sourceId hoặc resultId thay evidenceId. Thiếu kết quả, chuyến trống hoặc AI chưa duyệt không đồng nghĩa NO_DEFECT. Khi dữ liệu thay đổi, tải lại W10.
3. **Kết luận.** W11 gửi đúng outcome, defectIds, evidenceIds, reason, dùng ETag của W10. CONFIRMED cần lỗi thực tế và chứng cứ. NO_DEFECT có chứng cứ, defectIds rỗng. INSUFFICIENT thuộc kết quả nguồn, không gửi làm outcome W11. NEEDS_EVIDENCE là yêu cầu thêm căn cứ, không phải đóng Case. 409 source_not_ready giữ màn và nêu nguồn thiếu. Kết luận khác công bố kết quả cho Reporter.
4. **inboxAI · AIReviewInbox.** W12 lấy khung theo missionId, W35 lấy ảnh qua cặp frameFileId và sourceId. W13 dùng version của dòng. CONFIRM cần classification gồm defectTypeCode và severity. LINK phải chọn targetDefectId cùng phạm vi và giữ mức đích. DISMISS ghi lý do. Khi không có đích, targetDefectId=null theo schema. Không gửi classification cho LINK/DISMISS. Vùng vá tốt không đưa vào số lỗi.
5. **map · ProjectOverview, RiskAnalytics.** W14 theo routeId và cursor, W35 lấy từng cặp trong evidenceRefs. W15 chỉ PM, If-Match dùng ETag của cả kho tuyến. Hiện ảnh nguồn đã chọn và số báo cáo bị ảnh hưởng trước xác nhận. LINK gắn đúng nguồn vào lỗi đích. SPLIT gửi targetDefectId=null, classification riêng cho D2, lý do và evidenceFileIds. Nguồn còn lại vẫn thuộc D1. Không dời cả lịch sử sửa. 409 source_conflict thì dừng và tải lại. Sau thao tác làm mới W14, W16 và các Case bị ảnh hưởng.
6. **Mật độ.** W16 nhận from và to theo ngày địa phương, tính từ đầu ngày from đến trước ngày to. Một defectId đã xác nhận có trọng số 1. Hai Reporter + AI + Crew về D1 vẫn chỉ một điểm. Chỉ sau tách D2 thật mới tăng lên hai. Không tính lại từ trang W14 hiện tại. Severity chưa đánh giá hiển thị “Chưa đánh giá”, không suy LOW hay quyền sửa nhanh.

## Ca bắt buộc khi nghiệm thu

A08, A11, A16, A33, A43, A44. Thử PM ngoài dự án, Supervisor bấm ghi qua API PM, hai tab gửi cùng version, ảnh sai nguồn và đổi người dùng khi ảnh còn mở. Mất phản hồi giữ cùng Idempotency-Key và body. Khi 412, đọc lại dữ liệu trước khi tạo ý định mới. Không dùng lại request cũ với ETag mới một cách tự động. Không tự chuyển sang API cũ khi endpoint mới chưa bật.

## Quy tắc Report một lỗi một điểm · TARGET_CONFIRMED

Một Report mới phản ánh một lỗi nghi ngờ. M11 tạo Report riêng, chưa xác nhận một Defect thực tế. R17 có thể gồm nhiều ảnh của cùng lỗi. **Thêm ảnh** giữ nguyên nháp. **Thêm lỗi phản ánh** tạo nháp độc lập, bộ ảnh và khóa gửi mới. Sau khi gửi thành công, BE trả mã R18 riêng. Không tự gộp theo GPS.

- Ảnh đầu là evidence[0] trong yêu cầu, bất kể giờ chụp hay thứ tự upload hoàn tất. Phải có CAPTURE, latitude, longitude và accuracyMeters từ 0 đến 60 m. Ảnh sau không cứu được ảnh đầu thiếu GPS. BE giữ ảnh phụ và giờ chụp nếu có, không lưu thêm vị trí của ảnh phụ. Chỉ gửi UNKNOWN và bỏ location cho ảnh phụ nếu không cần gửi GPS.
- W09 yêu cầu chụp lại trước điều phối. M14 giữ reportId, dùng ảnh mới, kiểm GPS ảnh đầu bộ phản hồi và ETag hiện tại. Giữ ảnh cũ để đối chiếu. W07 đánh giá lại bằng vị trí mới. Bổ sung thông thường không di chuyển điểm. Khi W08 đã giao điểm, M14 trả 409.
- Báo cáo cũ thiếu GPS hoặc có nhiều vị trí chụp không thể xác định vẫn xem được. Supervisor yêu cầu bổ sung trước điều phối. Dữ liệu cũ không tự tách, không tự ghi đè và không suy ra lỗi từ số ảnh.

### Ánh xạ khi tích hợp

- W07/W08 dùng routeId của phiên bản đoạn đường. W37 trả roadSectionVersionId riêng và routeId của tuyến Crew. Nếu routeId trống, kiểm candidateRouteIds trước W19. Không thay bằng ID đoạn. W08 kiểm mọi Report của Case. Không gọi triage để vượt kiểm GPS.
- W10 trả missing_result khi còn thiếu và needs_link khi PM cần gắn hoặc tạo. W15 ghi nguồn FIELD thuộc điểm, dùng ETag W14. Sau đó tải lại W10. W11 lấy suggestedOutcome làm outcome, dùng nguyên defectIds và evidenceIds ở gốc cùng reason, If-Match của W10. Công bố sau đó là thao tác riêng.
- W12/W13 có thể trả 409 source_not_ready khi chưa có nguồn B6. W35/W41 kiểm quyền lại khi mở ảnh, không giữ URL sau đổi phiên. W23 ACCEPT mới hoàn thành sửa nhanh. TO_NORMAL giữ lịch sử và chờ gói NORMAL.
