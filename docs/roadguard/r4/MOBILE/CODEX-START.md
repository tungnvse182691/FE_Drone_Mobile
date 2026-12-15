# Yêu cầu cho Codex team MOBILE

1. Đọc `AGENTS.md` hiện có trong repo MOBILE, [quy tắc chung](../SHARED-RULES.md) và [hướng dẫn MOBILE](./MOBILE.md). Cập nhật `AGENTS.md` hiện có theo convention của repo. Thêm một mục RoadGuard R4 về luồng, quyền, dữ liệu và lệnh test áp dụng cho client này.
2. Dùng [openapi.yaml](openapi.yaml) làm hợp đồng dựng mock và client API. Giữ `operationId` khi đặt tên adapter hoặc tên ca. Gom client theo tag trong [API-INDEX.md](API-INDEX.md). Dùng [ui-flow.yaml](ui-flow.yaml) cho điều kiện mở màn, gọi lệnh, điều hướng và trạng thái lỗi.
3. Dựng mock từ ca [test-cases.json](test-cases.json) và ví dụ OpenAPI. Với scenario có thao tác từ client kia, mô phỏng đầu vào mà thao tác đó tạo ra. Dùng các nhánh trạng thái độc lập cho đang tải, chưa có dữ liệu, thiếu quyền, quá hạn, đồng bộ dở và lỗi có thể thử lại.
4. Ưu tiên nhận online và cache gói, camera/nguồn ký, hàng đợi, rồi Reporter. Kiểm khoá tài khoản/phân công/vòng, giới hạn mỗi bộ ảnh Crew từ 3 đến 5, khả năng thay ảnh khi đã đủ 5, chặn ảnh thứ 6, retry, GPS và luồng offline sau khi nhận.
5. Dùng adapter thật khi BE công bố đúng build và schema. B6 giữ mock theo `MOCK_ONLY_B6`. Ghi tên môi trường, build, ca đã chạy và kết quả. Nếu payload khác hợp đồng, ghi `operationId`, mã lỗi, response đã loại dữ liệu nhạy cảm và bước tái hiện để BE/FE cùng chốt.
6. Với B6, bổ sung quy tắc hiển thị hai mép đường và ca 9 km `H-M05` vào checklist agent. Kiểm hình học hiển thị riêng với các payload nghiệp vụ.
