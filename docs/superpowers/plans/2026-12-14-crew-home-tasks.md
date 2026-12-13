# Crew preview toàn bộ màn hình · Kế hoạch bàn giao mẫu 390 px

> **Cho Agent thực hiện** · Dùng Superpowers executing-plans khi trưởng nhóm yêu cầu tiếp tục sau khi đổi model. Giữ các ô trống đến khi có bằng chứng. Đây là kế hoạch trước khi viết mã. Không tự chuyển từ duyệt đặc tả sang tích hợp.

**Mục tiêu** · Crew thử được lịch, tiến độ, danh sách và toàn bộ 18 màn hình Crew trên Chrome để trưởng nhóm góp ý trước khi sửa ứng dụng.

**Kiến trúc** · Bản mẫu chạy riêng trên localhost. Các thao tác chỉ thay đổi trạng thái cục bộ trong mẫu. Không nhập app thật, không tạo route công khai vào Crew, không dùng phiên hay API thật. Ứng dụng tiếp tục dùng Expo Router và React Native sau khi duyệt mẫu.

**Công cụ** · [UI/UX Pro Max](../../../.agents/skills/ui-ux-pro-max/SKILL.md), Playwright MCP, Chrome DevTools MCP. Đọc [đặc tả](../specs/2026-12-14-crew-home-tasks-design.md), [nguyên tắc](../constitution.md) và [AGENTS.md](../../../AGENTS.md).

## Điểm dừng hiện tại

**Chờ trưởng nhóm thử và duyệt mẫu.** Task 1 đã mở rộng thành bản tương tác cho đủ 18 màn hình và đã kiểm trên Chrome. Sau khi nhận góp ý, chỉnh mẫu và kiểm lại phần bị ảnh hưởng trước khi chuyển sang Task 2.

## Task 1 · Mẫu tương tác để trưởng nhóm thử

Phạm vi gồm `index.html`, `preview.css`, `preview.js`, `studio.js` và ba ảnh minh họa trong [thư mục mẫu](../../design/crew-390/). Đây là bản xem thử tĩnh độc lập cho 18 màn hình gồm Trang chủ, Công việc, Chi tiết nhiệm vụ, Tiếp nhận, Thông báo, Dẫn đường, Bản đồ nhiệm vụ, Báo lỗi, Khảo sát, Đo và đánh giá, Chụp bằng chứng, Tiến độ, Xác nhận hoàn thành, Yêu cầu sửa lại, Nhật ký, Đồng bộ, Chi tiết đồng bộ và Hồ sơ. Không đưa dữ liệu mẫu vào `app/` hoặc `src/`, không thêm gói npm.

- [x] Đọc lại skill bắt buộc và hai màn gốc. Đối chiếu [token Mobile](../../../src/design-tokens.ts) và bảng màu Web trong đặc tả. Ghi rõ phông thực tế nếu máy thiếu phông chuẩn.
- [x] Dùng biểu tượng bốn ô ở góc phải để mở “Màn hình Crew” và chọn “Dữ liệu” hoặc một trong 18 mục. Mọi thao tác chỉ thay đổi trạng thái cục bộ, không giả thành công server.
- [x] Trang chủ có đầu trang gọn, lịch bảy ngày theo hạn UTC+7, về hôm nay, đổi tuần, bỏ lọc ngày, xem quá hạn và chưa có hạn. Giữ bố cục Minimal Studio và dùng bảng màu Hoàng Hải từ skill của trưởng nhóm. Chỉ dùng kính mờ ở thanh dưới. Màu của ứng dụng thật giữ nguyên.
- [x] Dùng một tập minh họa chung cho hai màn. Ngày hôm nay gồm một việc hoàn thành, một đang làm và một đã gửi chờ duyệt. Kỳ vọng hiển thị 1/3 khi đã tải đủ. Thêm việc bị hủy và lịch sử từ chối để xác minh chúng không làm tăng mẫu số.
- [x] Công việc hỗ trợ tìm theo mã, đổi nhóm, lọc tiếp nhận và chế độ, xóa lọc, tải thêm và quay lại. Thử tên tuyến dài, danh sách trống, đang tải, lỗi, lỗi một phần và một ngày có việc nằm ở trang tiếp theo. Khi còn trang, chưa hiển thị tỷ lệ cả ngày.
- [x] Mở từ thư mục mẫu qua máy chủ chỉ lắng nghe 127.0.0.1. Dùng Chrome có cửa sổ hiện rõ. Gửi URL cục bộ đang chạy cho trưởng nhóm. Giữ bản mẫu mở để thử.
- [x] Thực hiện ma trận dưới đây và kiểm tra từng màn hình secondary route ở 390 px. Ghi kết quả, lỗi và giới hạn bằng chứng. Không coi kiểm thử dữ liệu mẫu là đã chạy API.
- [ ] **Dừng để trưởng nhóm thử và góp ý.** Chỉnh trong phạm vi bản mẫu rồi kiểm lại phần bị ảnh hưởng. Chỉ đánh dấu duyệt khi có xác nhận của trưởng nhóm.

### Ma trận kiểm tra cho Task 1

Chiều rộng duy nhất là **390 CSS px**. Chiều cao khởi đầu 844 px là lựa chọn xem thử, có thể thay đổi khi hiện bàn phím. Hai máy chủ MCP dùng hồ sơ tách biệt. Mở cùng URL và chọn lại cùng kịch bản trên từng hồ sơ. Xác nhận chiều rộng vùng nội dung trình duyệt thực tế trước khi chụp.

| Công cụ | Thao tác | Bằng chứng đạt |
| --- | --- | --- |
| Playwright · `roadguard-playwright` | Xem cả hai màn ở sáng và tối. Đổi tuần, chọn ngày, bỏ lọc, quá hạn, chưa có hạn, lọc theo mã, chuyển tab rồi quay lại. | Bốn ảnh đại diện ở 390 px. Ngày và tiến độ đúng dữ liệu mẫu. Không có thẻ trùng. |
| Playwright | Thử tải thêm, lỗi một phần, làm mới, bàn phím, tăng cỡ chữ, cuộn tới cuối. | Giữ phần hợp lệ, không báo rỗng sớm, không che nút, không cuộn dọc lồng, chữ không bị cắt. |
| Chrome DevTools · `roadguard-chrome-devtools` | Kiểm kích thước, vùng chạm, trạng thái chọn, tương phản, tràn ngang và thanh dưới ở cả hai chế độ. | Vùng chạm tối thiểu 48 px, input từ 16 px. Không tràn ngang trang, không có chữ hoặc icon bị che. |
| Chrome DevTools | Kiểm console và mạng khi tải lại và thao tác. | Không có lỗi ứng dụng, không gửi yêu cầu đến BE, không dùng thông tin tài khoản, dữ liệu hoặc tài nguyên riêng tư. |

Nếu phiên Codex chưa nhận được công cụ, kiểm tra `codex mcp get roadguard-playwright` và `codex mcp get roadguard-chrome-devtools` rồi nạp lại phiên nếu cần. Kiểm tra đăng ký công cụ không thay thế việc chạy trình duyệt.

### Bản đang chờ duyệt · Hoàng Hải trên bố cục Minimal Studio · 14/12/2026

#### Điều hướng và bản đồ Crew

- Bốn tab giữ vị trí cuộn trong phiên. Chạm lại tab đang mở để về đầu trang. Thanh Tiếp tục phía trên bốn tab mở lại việc đang dở, cho chọn khi có nhiều bản nháp. Đồng bộ đếm các mục trong hàng đợi, kể cả bản ghi kết thúc gói. Nhãn màu đỏ chỉ xuất hiện khi bật mô phỏng lỗi. Tải lại trang sẽ xóa dữ liệu mẫu.
- Chạy từ thư mục Mobile bằng `python docs/design/crew-390/serve.py "D:/Project FE/FE_Drone_Web/node_modules/maplibre-gl/dist"`. Có thể thay đối số bằng thư mục dist của MapLibre GL JS 6.11.2 trên máy khác. Máy chủ chỉ phục vụ tài nguyên mẫu và thư viện tại 127.0.0.1. Không cài gói cho ứng dụng.
- MapLibre hiển thị hình học mẫu cục bộ, chưa dùng GPS thật, bản đồ nền địa lý, API hoặc tính lộ trình. Điểm A là đầu tuyến, B là cuối tuyến. Vòng 60 m lấy tâm tại lỗi đã chọn, dùng để đối chiếu. Khoảng cách hiển thị là đường thẳng mô phỏng. Không dùng vòng này để tự ghép lỗi hoặc thay cho kiểm tra phạm vi bảo hành.

| Màn hình | Cách thử trong bản mẫu | Phạm vi cần góp ý |
| --- | --- | --- |
| Chi tiết nhiệm vụ và Bản đồ nhiệm vụ | [FIELD-041](http://127.0.0.1:4390/docs/design/crew-390/?map=041) mở sát lỗi, có nút xem cả tuyến và định vị Crew. Quay lại để xem chi tiết. | Có cần hiện bản đồ nhỏ ngay trong bảng chi tiết? |
| Khảo sát tuyến | [FIELD-032](http://127.0.0.1:4390/docs/design/crew-390/?map=032) hiện cả tuyến và hai đầu. Ghi lỗi rồi mở lại để xem các điểm mẫu. | Có cần tô đoạn đã khảo sát hay chỉ cần điểm lỗi đã ghi? |
| Tiến độ sửa chữa và Yêu cầu sửa lại | [FIELD-058](http://127.0.0.1:4390/docs/design/crew-390/?map=058) cho chọn điểm số hoặc danh sách. FIELD-038 mở gói sửa lại rồi xem vị trí. | Có cần mở thẳng hồ sơ thi công từ điểm đang chọn? |
| Chỉ đường | Bảng trượt xác nhận điểm đi và điểm đến. Khi khảo sát chưa chọn lỗi, bản mẫu lấy đầu tuyến A. | Có cần cho chọn đầu A hoặc B? App hiện hành dùng Google Maps sau khi xác nhận. |
| Lỗi mới, Đo và đánh giá | Đề xuất mở bản đồ theo yêu cầu từ biểu mẫu. | Lỗi mới cần đối chiếu phạm vi dọc tim tuyến giữa hai đầu. Đo lỗi đã giao cần đối chiếu vị trí gốc. |
| Chụp bằng chứng, Xác nhận hoàn thành | Đề xuất giữ khung ngắm rộng, hiển thị tóm tắt GPS và mở đối chiếu theo mã lỗi khi cần. | Phân biệt độ chính xác của máy, khoảng cách đến tim tuyến và khoảng cách đến lỗi gốc. Fast Track dùng GPS trước sửa. |
| Đồng bộ | Đề xuất chỉ báo dữ liệu tuyến đã sẵn sàng khi mất mạng. | Chưa kiểm chứng bản đồ ngoại tuyến trên thiết bị thật. |

- Dùng Solar Orange cho lựa chọn, mã nhiệm vụ, tiến độ và hành động chính. Nền sáng Mineral Stone `#efece6`, tối Obsidian `#0e0c0d`. Mặc định tối, đổi nhanh bằng biểu tượng mặt trời hoặc mặt trăng ở đầu trang.
- Thanh cố định phía dưới hiện biểu tượng và nhãn Trang chủ, Công việc, Đồng bộ, Hồ sơ. Các bước hiện trường chọn tab Công việc. Giữ thanh khi tìm kiếm và đo đạc. Theo bản đầu, bản đồ và camera dành trọn màn hình và có nút quay lại.
- Kiểm tra Chrome DevTools ở 390 × 844 trên hai nền. Cả bốn tab chuyển đúng và cuộn được hết nội dung. Ba thẻ hôm nay nằm trọn phía trên thanh dưới ở cỡ chữ mặc định. Không có lỗi console. Thay đổi chỉ áp dụng cho bản mẫu Crew.


[Mở mẫu 390 px](http://127.0.0.1:4390/docs/design/crew-390/). Chạm biểu tượng bốn ô ở góc trên bên phải để chuyển nhanh giữa 18 mục, thử tình huống danh sách hoặc đổi sáng và tối. Tải lại trang để đặt lại nhiệm vụ, bản nháp và hàng đợi. Trình duyệt ghi nhớ lựa chọn giao diện.

- Bảy mục mở dưới dạng bảng trượt ngay tại chỗ, gồm Nhận việc, Chi tiết nhiệm vụ, Thông báo, Chỉ đường, Yêu cầu sửa lại, Nhật ký thực hiện và Chi tiết đồng bộ. Đóng bằng dấu ×, chạm bên ngoài hoặc bấm Quay lại. Các biểu mẫu dài, bản đồ và camera vẫn dùng trọn màn hình.
- **Thử khảo sát** từ Nhận việc → FIELD-044 → Nhận nhiệm vụ → Mở chuyến khảo sát → Ghi lỗi mới. Chọn ổ gà, nhập 30 × 25 × 4 cm, kiểm tra kết quả tự tính 0,003 m³, xác nhận điều kiện kỹ thuật và chụp 3 ảnh. Chọn Sửa nhanh tại chỗ, chụp 3 ảnh sau, xác nhận rồi kết thúc chuyến. Có thể thử chuyến không có lỗi ở FIELD-032.
- **Thử gói NORMAL** từ Tiến độ sửa chữa → FIELD-058. Ghi 3 ảnh trước và 3 ảnh sau cho từng lỗi. Chỉ khi đủ cả ba lỗi mới có nút đưa gói vào hàng đợi. Mở FIELD-038 để xem yêu cầu làm lại của PM.
- **Thử tình huống phụ** từ Nhận việc → Thử mất mạng để kiểm tra khóa nhận việc. FIELD-046 là phân công thay thế nên chỉ được nhận. Trong Công việc, tìm 045 rồi chạm thẻ để đọc đầy đủ tên tuyến dài. Ở Trang chủ, Chụp ảnh cho chọn nhiệm vụ đang làm.
- **Đã kiểm bằng Playwright MCP** trên Chrome 390 × 844 ở cả hai chế độ và chữ 100% cùng 150%. Cả 18 mục không tràn ngang, các nút đang hiển thị đo được từ 48 × 48 px. Đã thử các luồng trên, xem lại ảnh, đóng popup, bỏ bản nháp lỗi mới, giữ từ khóa sau khi đóng chi tiết và quay về Trang chủ sau một lần bấm từ Đồng bộ khi kết thúc FIELD-044.
- **Chrome DevTools MCP** ghi nhận Trang chủ và Công việc rộng 390 px, ô tìm kiếm 16 px, không có thông báo console, 8 yêu cầu localhost trả 200. Chrome Windows dùng Segoe UI và Consolas khi thiếu SF Pro và SF Mono.
- **Giới hạn**. Camera mô phỏng ba góc nhìn bằng cùng một ảnh cho từng bộ. Ba ảnh nguồn từ RP6 v1.7, mã AI-03, AI-08 và AI-06. Bản đồ, khoảng cách 18 m, chính sách ổ gà và hàng đợi đều là ví dụ giao diện. Chưa chạy Expo, GPS, camera thật, đồng bộ máy chủ hoặc kiểm thử nghiệp vụ BE. Chưa duyệt thay đổi màu ứng dụng.

### Lịch sử kiểm bản đầu ngày 14/12/2026

Mở [mẫu tương tác](http://127.0.0.1:4390/docs/design/crew-390/) trong Chrome. Bấm **Dữ liệu minh họa** để đổi tình huống. Tìm `FIELD-045` trong **Công việc** để thử tên tuyến dài và màn chi tiết.

- Playwright MCP kiểm lịch UTC+7 qua ranh giới năm, tỷ lệ hôm nay 1/3, lọc quá hạn và chưa có hạn, phân trang, loại mục trùng, giữ kết quả khi lỗi một phần, làm mới, tìm theo mã, lọc, lịch sử và quay lại. Đã thử bàn phím vật lý và tăng cỡ chữ 150% ở chiều rộng 390 px. Có bốn ảnh của hai màn ở hai chế độ.
- Chrome DevTools MCP đo hai màn ở 390 × 844 CSS px. Các nút đo được từ 48 px, ô tìm kiếm 16 px, lịch đủ bảy ngày và nội dung cuối cuộn được qua thanh dưới. Những cặp màu chữ lấy mẫu đạt ngưỡng 4,5:1. Console trống và các yêu cầu đều là tài nguyên localhost.
- Chrome dùng Segoe UI và Consolas để hiển thị trên máy này. Đã xác minh trạng thái focus của ô nhập và việc hiện lại thanh dưới khi rời ô. Bàn phím cảm ứng của Android, ứng dụng native và tích hợp API chưa được kiểm trong Task 1.

### Lịch sử mở rộng bản trước Minimal Studio ngày 14/12/2026

- Bộ chọn **Màn hình** đã mở được 16 route còn lại bên cạnh Trang chủ và Công việc, tổng cộng 18 màn hình Crew. Tất cả dùng dữ liệu minh họa cục bộ, có nút quay lại và không gọi BE.
- Playwright kiểm tra từng route ở 390 × 844. Chiều rộng tài liệu không vượt viewport. Các nút thao tác đo được từ 44 px, nút quan trọng từ 48 px. Đã thử tính thể tích `80 × 45 × 8 / 1.000.000 = 0,0288 m³`, chụp ảnh minh họa, nộp hoàn thành vào hàng đợi và trạng thái offline.
- Chrome DevTools MCP xác nhận không có lỗi console và chỉ có 5 yêu cầu localhost tới HTML, CSS, JS và logo. Chưa kiểm camera, GPS, native Expo hoặc API thật.

## Task 2 · Chỉ sau khi duyệt mẫu

- [ ] Ghi nhận những thay đổi được duyệt và cập nhật đặc tả. Đối chiếu lại phiên bản FE, BE và hợp đồng. Lập các bước thực hiện theo thay đổi đã duyệt trước khi sửa mã.
- [ ] Chuyển phần trình bày sang [Trang chủ](../../../app/%28crew%29/home.tsx) và [Công việc](../../../app/%28crew%29/tasks.tsx). Giới hạn biến thể giao diện theo màn tại [layout](../../../app/%28crew%29/_layout.tsx) và [thanh dưới](../../../src/components/BottomNav.tsx). Không sửa mặc định các vai trò khác.
- [ ] Tái sử dụng `useCrewInbox`, `crewTasksDueGroups` và [API hiện có](../../../src/api/crewApi.ts). Kiểm phiên, quyền, lịch sử, hạn UTC+7, cursor, nháp và lỗi từng phần. Xác minh không mang dữ liệu mẫu vào ứng dụng. Không thay đổi BE.
- [ ] Tái hiện lỗi bundle nếu có. Chỉ tách module Web và native tại import gây lỗi. Không thay thế khóa ký, phiên hoặc SQLite bằng xác nhận giả.
- [ ] Chạy typecheck, kiểm thử Crew và hồi quy liên quan, bundle Web, kiểm Chrome 390 px theo ma trận trên với phiên QA hợp lệ. Ghi riêng kết quả mẫu, HTTP, native và phần chưa kiểm. Không chạy máy ảo.

## Đối chiếu trước khi thực hiện

| Nguồn | Điều cần giữ |
| --- | --- |
| Đặc tả mục 1–3 | Thử hai màn và các thao tác trong Task 1 trước khi sửa ứng dụng ở Task 2. |
| Đặc tả mục 4 | API phân trang theo cursor, không có bộ lọc tuần. Hồ sơ đã gửi chưa được tính hoàn thành. |
| Đặc tả mục 5–6 | Mẫu tách biệt khỏi quyền thật. Kiểm tra hai chế độ ở 390 px, không tuyên bố đã nghiệm thu thiết bị. |
| Trạng thái repo khi lập kế hoạch | Mobile tại `6739b26`, mã ứng dụng tại `5c8bcbe`. Đối chiếu BE trước đó tại `355e70da`. Chưa chạy UI, HTTP hoặc native. |
