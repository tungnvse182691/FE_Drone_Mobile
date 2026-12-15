# Phiếu dựng một màn Mobile

Điền ngắn trong kế hoạch hoặc chat. Không tạo thêm file trong repo nếu task không yêu cầu. Ghi “không áp dụng” kèm lý do cho mục không liên quan.

## 1. Constitution · Chọn đúng phạm vi

- Vai trò, route có nhóm, điểm vào, đối tượng và ID ổn định …
- Chế độ (mẫu, tích hợp đã giao, hoặc chỉ review) … · FE SHA … · BE SHA và thay đổi cục bộ … · gói contract/ngày …
- Ảnh chuẩn gần nhất … · thành phần dùng lại … · khác biệt có lý do … · quyền phải giữ …

## 2. Specify · Viết từ góc nhìn người dùng

“Tôi là …, khi … tôi cần biết … để … . Sau khi bấm … tôi thấy … và có thể quay về … .”

| Nội dung hoặc nút | operationId, trường và đơn vị | Điều kiện hiện/bật | Khi thiếu, lỗi hoặc offline |
| --- | --- | --- | --- |
| Tiêu đề / mã | … | … | … |
| Trạng thái / số liệu | … | … | … |
| Thao tác chính | … | … | … |

## 3. Clarify · So nguồn

- Quyết định đã có … · FE đang làm … · BE hỗ trợ … · chênh lệch và bước bị ảnh hưởng …
- Chỉ hỏi nếu câu trả lời làm đổi quyền, dữ liệu hay luồng. Vẫn làm phần độc lập.

## 4. Plan · Lắp khung và dữ liệu

- Từ trên xuống … → … → … · vùng cuộn … · nút chính … · sheet/trang riêng vì … · Back giữ …
- Query … · khóa cache theo môi trường/actor/resource … · phân trang … · quyền, null và enum lạ …
- Mutation … · method/path … · ID đường dẫn … · schema/body … · nguồn ETag … · journal/key … · mã HTTP và receipt … · đọc lại … · khi timeout …
- File sửa … · test liên quan … · cách hoàn tác không mất nháp …

## 5. Tasks · Chia theo kết quả nhìn thấy

| Việc | Đầu ra | Cách kiểm |
| --- | --- | --- |
| T1 mẫu độc lập | Luồng chính, Back, rỗng, lỗi, chờ | Chrome 390 sáng/tối, 100/150%, ảnh đối chiếu |
| T2 nếu được giao tích hợp | Adapter có test DTO, guard và lỗi | Fixture khớp contract, không quyền, sai phiên, timeout |
| T3 nối màn đã duyệt | Chỉ một tác động cho một ý định | Nhấn hai lần, mở lại, stale, readback, kiểm native đúng phạm vi |

## 6. Analyze · Tự thử

Mở từ đường vào thật → nhận ra đối tượng → thực hiện → gián đoạn → quay lại → kiểm đúng ID, bản nháp, trạng thái và lối thoát. Viết một ca sai quyền và một ca dữ liệu thiếu. Chốt mẫu mới trước bước nối thật.

## 7. Implement · Bàn giao

Đường dẫn thử … · thao tác … · kết quả mong đợi … · hình trước/sau … · lệnh đã chạy … · mock … · HTTP … · Android … · phần chưa kiểm và rủi ro …

---

## Prompt mở chat mới

**Mẫu.** Dùng $roadguard-mobile-ui để tạo preview [vai trò, màn, mục đích] theo mẫu Crew đã duyệt. Mở hai ảnh gần nhất từ gallery, điền phiếu ngắn, giữ đúng quyền và điểm quay lại. Test Chrome 390 px sáng/tối và chữ 150%. Dừng ở preview, chưa gọi API thật.

**Tích hợp.** Dùng $roadguard-mobile-ui nối [màn đã duyệt] cho [vai trò] theo [gói Mobile và SHA BE]. Truy từ CTA đến operationId, kiểm FE/BE và điền bảng dữ liệu. Giữ giao diện đã duyệt. Test adapter, guard, nhấn lặp, lỗi mạng, đọc lại và Back. Báo riêng những gì đã chạy trên mock, HTTP và thiết bị.
