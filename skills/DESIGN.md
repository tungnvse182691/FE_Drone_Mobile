# RoadGuard — UI/UX rules

Nguồn UI chính. Mọi task sửa hoặc kiểm thử/review UI đọc phần liên quan trước khi làm. Authority/business/security theo `AGENTS.md`; external skills chỉ tư vấn, không cấp quyền đổi API, package, navigation hoặc design tokens.

## 1. Nhận diện và nền tảng

### Dựng theo mẫu đã duyệt ngày 14/12/2026

[Ảnh chuẩn và chú thích](../docs/design/crew-390/reference/README.md) · [Mở bản tương tác](../docs/design/crew-390/README.md) · [Từ màn hình tới API](../.agents/skills/roadguard-mobile-ui/references/api.md) · [Phiếu giao việc](../.agents/skills/roadguard-mobile-ui/assets/screen.md)

Mốc `1b35a5a` là chuẩn thị giác cho các màn Mobile mới. Áp dụng bố cục theo công việc của từng vai trò. Giữ tên sản phẩm, nhịp đọc, bảng màu, chữ, cách chuyển trạng thái và hành vi quay lại. Các màn native chưa chuyển đổi vẫn theo token hiện hành và quyết định có phạm vi ở mục 6. Duyệt hướng thiết kế chung không mở quyền thay theme toàn app hay gọi API thật.

#### 1A. Bảng tra khi dựng màn

Đọc biến đầu và **quy tắc ghi đè cuối** [preview.css](../docs/design/crew-390/preview.css). Bảng dưới để đối chiếu. HTML dùng biến hiện hữu, native ánh xạ qua [design-tokens](../src/design-tokens.ts) và variant dùng chung trong phạm vi đã duyệt. Nếu chưa có token, chỉ bổ sung ở nguồn này khi được giao. Không rải mã màu trong JSX, không tạo theme song song.

| Vai trò màu | Biến | Sáng | Tối |
| --- | --- | --- | --- |
| Nền trang, thẻ, nền con | `canvas / surface / surface-subtle` | `#efece6 / #ffffff / #f7f4ef` | `#0e0c0d / #1c1819 / #141112` |
| Tên, nội dung phụ, chú thích | `ink / secondary / muted` | `#171310 / #4d453e / #665d55` | `#f5f2ee / #bdb5ae / #aea59e` |
| Nhấn, chữ nhấn | `accent / accent-ink` | `#f97316 / #b53808` | `#f97316 / #ff9447` |
| Nút chính 135° và chữ | `cta-bg / on-selected` | `#ca4409 → #b23707 / #ffffff` | `#f97316 → #fb8a3c / #14100d` |
| Đạt, chú ý, lỗi, thông tin | `signal / warning / danger / info` | `#146c35 / #9a4106 / #b41538 / #075985` | `#4ade80 / #fbbf24 / #fb7185 / #38bdf8` |

Ghép màu trạng thái với nền `*-bg` và chữ/icon có nghĩa. Dùng `accent-ink` cho liên kết nhỏ. Khi native chưa có gradient được duyệt, dùng cặp `selected / on-selected` đủ tương phản, ghi rõ khác biệt. Đổi sáng/tối trong Hồ sơ. Chỉ thanh điều hướng đáy được dùng kính mờ.

| Thành phần ở 390 px | Cách lắp và cách co giãn |
| --- | --- |
| Khung | 16 + 358 + 16. Một vùng cuộn. Header cách trên ít nhất 16 hoặc safe area, dưới 14, gap 8. Tên trang trái, mô tả phụ 13, tối đa hai nút tròn 48 bên phải khi có chức năng. Trang con có một Back bên trái. |
| Nhịp chữ | Tiêu đề trang 22/700 và sheet 20/700 cùng line-height 1.22, tracking −0.025em. Nhóm 16/600, tên việc 16/650 (600 nếu font thiếu), dữ liệu nhập 16. Thân 14/400 × 1.45, nút 14/600, mã hiển thị 14/700 mono, phụ 13/400, nhãn 12/600. Giữ 6 cỡ, không co chữ để ép vừa. |
| Thẻ tổng | Bo 22, viền `line` mảnh, bóng `shadow` nhẹ. Đầu thẻ Trang chủ cao tối thiểu 98, minh họa đường và phương tiện ở phải khoảng 51%, chừa vùng số bên trái. Khi chữ lớn, thu hoặc ẩn minh họa trước. Chỉ số có dữ liệu, chia đều tối đa ba cột, vạch phân cách mảnh. |
| Dòng công việc | Bo 20, đệm 12, cách ảnh 14. Ảnh 72 × 78 bo 15, icon loại việc góc phải dưới, thiếu ảnh dùng icon trung tính. Nội dung co được, gap 4. Dòng đầu mã và chip, sau đó tên, tuyến, hạn. Cho chip xuống hàng trước khi cắt thông tin quan trọng. |
| Tìm kiếm và thao tác | Ô tìm kiếm bo 16, đệm ngang 10. Lối tắt bo 16, icon 18. Icon điều hướng 21, nét 1.7 trong preview. Chọn MaterialIcons tương ứng ở native. Nút có nhãn hoặc tên trợ năng và vùng chạm tối thiểu 48 × 48. |
| Trạng thái | Chip bo tròn, đệm dọc 4 ngang 8, icon 13, cách chữ 4, nhãn 12/600. Màu cùng nghĩa trên mọi màn, không dựa riêng vào màu. Chip thông tin không giả làm nút. |
| Sheet | Rộng 370, cách mép 10, bo 26, đệm ngang 18, cao tối đa 89% viewport, tiêu đề cố định, nội dung cuộn. Dùng cho xem nhanh, đổi lựa chọn, lọc và một xác nhận. Trả focus về hàng mở. Không chồng sheet. |
| Dock | Rộng 366, cách hai mép 12, đáy ít nhất 8 hoặc safe area. Icon 21, nhãn 12/600, mỗi tab cao ít nhất 52, tab chọn có nền nhấn dịu. Dành 108 + safe area dưới danh sách và kiểm lại khi chữ lớn. Chỉ hiện ở màn cần chuyển khu vực. |

#### 1B. Chọn màn gần nhất rồi thay dữ liệu

| Câu hỏi của người dùng | Thứ tự từ trên xuống | Đối chiếu trong mẫu |
| --- | --- | --- |
| Hôm nay cần làm gì? | Header → thẻ tiến độ có mẫu số → lịch tuần nếu có hạn → tối đa hai lối tắt phân cấp → nhóm việc. Chọn ngày cập nhật nhóm và có đường về hôm nay. | [Trang chủ](../docs/design/crew-390/reference/Trang-chu.png) · [agenda.js](../docs/design/crew-390/agenda.js) |
| Việc nào cần chú ý? | Chờ xử lý → tìm kiếm, làm mới, lọc → nhóm trạng thái → danh sách. Phân biệt chưa có dữ liệu với bộ lọc không khớp. Giữ ngày, lọc và vị trí khi Back. | [Công việc](../docs/design/crew-390/reference/Cong-viec.png) · [preview.js](../docs/design/crew-390/preview.js) |
| Đang xử lý đâu, còn thiếu gì? | Trạng thái kết nối, số mục thật, hành động phục hồi → nhóm hàng → tài liệu đúng đối tượng. Hiện tiến độ tải và xác minh riêng. | [Đồng bộ](../docs/design/crew-390/reference/Dong-bo.png) · [sync.js](../docs/design/crew-390/sync.js) |
| Tôi là ai, đổi được gì? | Bìa, avatar, tên và vai trò → thống kê nếu có nguồn → nhóm thông tin → cài đặt. Chỉ mở chỉnh sửa từng trường có quyền. | [Hồ sơ](../docs/design/crew-390/reference/Ho-so.png) · [profile.js](../docs/design/crew-390/profile.js) |
| Đúng điểm chưa? | Đối tượng, bản đồ nhỏ có thể mở rộng, ảnh đối chiếu, lựa chọn và lý do khóa. Mất định vị vẫn tra được địa danh có nguồn. | [Xác minh](../docs/design/crew-390/reference/Xac-minh.png) · [crew-map.js](../docs/design/crew-390/crew-map.js) |
| Gửi đủ chưa? | Tiến độ theo nhóm → yêu cầu → tệp có thể mở → còn thiếu → xác nhận. Tách tệp tham khảo, nháp và tệp đủ điều kiện. | [Trước và sau](../docs/design/crew-390/reference/Anh-truoc-sau.png) · [field.js](../docs/design/crew-390/field.js) |

**Ví dụ đổi vai trò.** Reporter xem bổ sung dùng cấu trúc Đồng bộ, đầu thẻ là lý do, dưới là ảnh gốc và ảnh mới, cuối là “Gửi bổ sung”. Drone dùng danh sách Công việc cho các chặng, chi tiết có bản đồ phạm vi và clip hiện hành. Tiến độ tải tệp tách khỏi độ phủ. Thiếu hạn thì bỏ lịch, thiếu tổng thì bỏ phần trăm, thiếu quyền thì bỏ lối tắt tương ứng. Auth tập trung một biểu mẫu. Không sao chép xe Crew, lịch, chính sách hay tab chỉ để lấp khoảng trống.

**Lắp trong Expo.** Mở [thư viện component](../src/components) trước. Ghép `SafeAreaScreen → AppHeader → danh sách/biểu mẫu → BottomNav` theo layout thật, tránh lồng hai vùng cuộn hoặc dựng dock thứ hai. Ưu tiên `Card, DisplayCodeText, StatusBadge, InputField, Button, EmptyState`. Kiểm props và variant trong source. Giữ chi tiết đầy đủ ở màn con. Chỉ tách `.web.tsx` và `.native.tsx` tại adapter bản đồ, camera hoặc phần cứng khi cần. Mọi màn có bản đồ đều có chuyển chế độ **Vệ tinh / Bản đồ** (bản đồ Reporter chỉ hiển thị vị trí GPS người dùng / phản ánh của mình, không vẽ tuyến dự án). Không hiển thị `Mã người dùng` (UUID) trong `Sửa hồ sơ`. **Cấm tuyệt đối hard-code từ bản preview vào `app/` và `src/`:** không mang DOM, mock, fixture địa danh/nhiệm vụ giả, selector chọn màn, dòng “Bản mẫu”, dropdown mô phỏng GPS hay nút thử lỗi vào app thật; mọi trạng thái phải đến từ API, SQLite bền vững và cảm biến thiết bị thật.

#### 1C. Ví dụ lắp màn mới từ hai mẫu

**Drone · chi tiết chặng.** Dùng khung Xác minh và cách hiển thị tiến độ của Đồng bộ. Bản phác sau minh họa dữ liệu thử. Tên tuyến và số thứ tự chỉ hiện khi có nguồn đáng tin cậy.

```text
‹  Chi tiết chặng
   Tuyến N3 · Chặng 3

┌───────────────────────────────────┐
│ Km6 → Km9        Cần bổ sung      │
│ [Bản đồ tô phần còn thiếu]        │
│ Thiếu đoạn Km7+200 – Km7+450      │
└───────────────────────────────────┘

Clip hiện tại
[Ảnh video]  Clip chặng 3     Xem ›
             Đã tải · Thiếu độ phủ

[          Chọn clip thay thế       ]
```

1. Đọc [ảnh Xác minh](../docs/design/crew-390/reference/Xac-minh.png). Lấy vị trí header, thẻ và bản đồ. Đổi điểm PM thành phạm vi tuyến của chặng. Khi không có dữ liệu bản đồ, giữ khoảng mét bằng chữ.
2. Lấy hàng có trạng thái từ [Đồng bộ](../docs/design/crew-390/reference/Dong-bo.png). Dùng một hàng cho clip hiện hành. Không có ảnh xem trước thì dùng icon video. Chọn tệp mở bước đối chiếu chặng và xác nhận, chưa gửi tại lúc chọn.
3. Khi mất mạng, giữ tệp theo đúng chặng nếu được phép. Sau 202 chuyển nhãn sang “Đang kiểm tra clip”. Khi kết quả đủ, bỏ nút thay nếu không còn quyền và cập nhật hàng đúng chặng. Xem [cách gắn M16–M19](../.agents/skills/roadguard-mobile-ui/references/api.md).
4. Thử một chặng có tên dài, hai chặng cùng trạng thái, clip cũ đã thay trên thiết bị khác, quay lại danh sách sau khi xem. Kiểm đúng chặng, không mất bộ lọc, không thay ba clip còn lại.

### Chuẩn chung cho thiết kế Mobile mới

Đọc [skill RoadGuard Mobile UI](../.agents/skills/roadguard-mobile-ui/SKILL.md) và [checklist](../.agents/rules/mobile-ui.md). Áp dụng cho mọi vai trò. Các token native hiện hữu bên dưới giữ nguyên tại những màn chưa được duyệt chuyển đổi.

- Mẫu dùng Mineral Stone `#efece6`, Obsidian `#0e0c0d` và Solar Orange `#f97316`. Lấy vai trò màu, độ tương phản, góc bo và khoảng cách từ [preview.css](../docs/design/crew-390/preview.css). Thanh dưới có thể dùng kính mờ. Giữ nội dung và thẻ dễ đọc ngoài trời.
- Mọi màn và sheet dùng cùng họ sans-serif hệ thống theo `--ui` trong preview.css. Ưu tiên SF Pro nếu có, tiếp theo Segoe UI hoặc system-ui. Chỉ mã nhiệm vụ dùng `--mono`. Không đặt phông riêng cho từng trang, badge, bản đồ hay control. Dùng cỡ tương đối, tôn trọng thiết lập cỡ chữ và dấu tiếng Việt.
- Chuẩn chữ tính theo px ở tỷ lệ 100%. Tiêu đề trang 22/700, tiêu đề sheet 20/700, tiêu đề nhóm 16/600, tên việc 16/650 (fallback 600), nhập liệu 16, thân bài 14/400, nút bấm 14/600, thông tin phụ 13/400, nhãn ngắn 12/600. Cỡ chữ lấy từ sáu biến `--type-*`. Không thêm số lẻ từng màn. Kiểm computed style của tiêu đề và chữ trong form trên cả sáng lẫn tối.
- Camera có một nút Back ở tiêu đề, ảnh gần nhất kèm số lượng ở trái, nút chụp chính giữa và nút dùng ảnh bên phải. Nêu rõ số ảnh còn thiếu, tách thao tác bỏ ảnh sang sheet xem lại. Khi cỡ chữ lớn, ẩn icon phụ trước khi để nhãn hành động xuống hàng. Không thay đổi các ngưỡng nghiệp vụ để vừa bố cục.
- Trên màn chụp, ưu tiên hai dòng cho trạng thái GPS, khoảng cách và sai số. Cho phép xuống thêm dòng khi chữ lớn hoặc cần giải thích cảnh báo, lý do chỉ lưu nháp. Giữ số và đơn vị đo cùng nhau.
- Xem bằng chứng trong sheet, ưu tiên diện tích ảnh, cho đổi ảnh và phóng to tại chỗ. Khối GPS gọn hiển thị vị trí Crew, vị trí lỗi và khoảng cách khi có mốc độc lập. Dùng màu chấm giống bản đồ, kèm nhãn và thời điểm lấy mốc. Không suy diễn GPS mới khi xem lại ảnh.
- Dropdown trong trang và sheet dùng chung phông chữ, nền, góc bo và mũi tên. Đánh dấu lựa chọn hiện tại bằng màu nhấn và dấu tích. Mỗi dòng cao tối thiểu 48 px. Kiểm tra khi mở, đóng, bị khóa và đổi giao diện sáng/tối.
- Lề 16, khoảng cách 8–16, một hành động chính. Mã và trạng thái ở đầu hàng, tiếp theo là tên và vị trí, thời gian giao, hạn và hành động. Đặt việc quá hạn trước, sau đó ngày hạn tăng dần, cuối cùng chưa có hạn. Chỉ hiển thị “Mới giao hôm nay” theo ngày giao tại Việt Nam.
- Crew giữ Trang chủ, Công việc, Đồng bộ, Hồ sơ. Camera và bản đồ tập trung có nút quay lại. Dùng các đích sẵn có ở vai trò khác. Chi tiết ngắn dùng sheet. Hàng trong danh sách và hàng đợi cùng mở một bản ghi theo mã, có ảnh xem lớn và lối về đúng nguồn.
- MapLibre dùng chung màu trong từng chế độ, phân biệt vị trí người dùng, đích và phạm vi. Không suy ra lộ trình từ đường thẳng. Khi mất GPS, ẩn hướng và vị trí chưa xác định.

### Riêng preview Crew theo bàn giao RC3 ngày 14/12/2026

- Một lỗi có một mốc từ ảnh đầu đạt của bộ hiện trường hoặc trước sửa. Ảnh 4, 5 không thay mốc. Sai số GPS tối đa 60 m. Lỗi mới trong hai đầu tuyến và cách tim tuyến tối đa 60 m. Khảo sát/đo tối thiểu 3 ảnh. Sửa tối thiểu 3 trước và 3 sau, có thể dùng lại bộ đo cùng lần đi.
- NORMAL đối chiếu từng ảnh sau với **lỗi gốc** và lần sửa. Đến 60 m cho nộp, trên 60 đến hết 120 m cảnh báo PM và vẫn cho nộp. Trên 120 m, GPS thiếu hoặc yếu chỉ lưu nháp, không cộng số ảnh đạt. Hiện kết quả trước nút chụp, xem được ảnh trước. Fast Track dùng mốc trước sửa, không yêu cầu GPS mới cho bộ sau.
- Dữ liệu và vị trí trong mẫu là mô phỏng. Đối chiếu lại BE đã pin trước khi tích hợp. Không dùng quy tắc Crew cho video Drone hoặc bằng chứng Reporter.

### Nền tảng ứng dụng hiện hữu

Các giá trị gold, Roboto và bo góc cũ dưới đây thuộc màn native chưa chuyển đổi. Màn mới dùng mục 1A–1C. Giữ quy tắc thương hiệu, component và quyền trên cả hai.

- Bê tông Hoàng Hải; Splash/Loading dùng `assets/logo_hoanghai.png` đầy đủ tên/slogan. Màn nội bộ/AppHeader/login/App Icon dùng `assets/logo_hoanghai_icon.png` chỉ biểu tượng xe bồn, không chữ.
- Android-first, Expo Router hiện hành, shared `AppHeader`/`SafeAreaScreen`/`Card`/`Button`/`BottomNav`/badge. Tái dùng component/variant trước khi tạo mới; không đổi default toàn app để sửa riêng một màn.
- `src/design-tokens.ts` là nguồn màu/typography/spacing/radius. Navy/secondary `#2D3748`, primary gold `#C9A227`, brandGold `#8C6D1F`, primaryDark `#6B5219`; chữ `#1A1D20`, surface trắng, nền `#F8F9FA`, border `#E2E5E9`. Giữ semantic success/warning/error/info hiện hành; không màu tím/Dynamic Color mặc định, gradient hoặc shadow đậm.
- Roboto cho nội dung chức năng, Roboto Medium cho tiêu đề/label/KPI; Sansation chỉ thương hiệu/headline. Theo typography tokens: headline 24, title 20/16, body 16/14, label 14/11, caption 12 với line height hiện có. Không ép font scale hoặc nhồi chữ nhỏ để vừa layout.
- Spacing nền 4/8/16/24/32dp; margin màn và padding card 16dp. Radius mặc định card 12, input/button 8, chip pill; dùng token/component thật, không sao chép một bảng token khác. Scoped owner overrides ở mục 6 có ưu tiên trong đúng màn, không thay token global.
- Chỉ MaterialIcons, không Ionicons/emoji hoặc icon màu tự chế. Icon truyền nghĩa phải có text/accessibility label; icon trang trí không tạo focus thừa.
- UD-06: không tiền/dự toán/chi phí/định mức vật tư; hiển thị phương án kỹ thuật, kích thước thực tế và hạn hoàn thành. Hiển thị defect bằng helper chuẩn, không raw enum.

## 2. Hierarchy, card và mật độ

- Viewport đầu trả lời: đang xử lý việc gì, trạng thái thật, bước tiếp theo. Tách title → thông tin quyết định → metadata; không rải text ngang cấp. Nhóm theo tác vụ, dùng heading/divider và spacing có hệ thống.
- Card cùng loại phải chung radius/padding/header/status placement; chỉ card có nội dung/hành động riêng mới tách. Không bọc mọi dòng thành card, lạm dụng border/shadow hoặc tạo khoảng trống vô ích. Dense row dành cho danh sách, card rộng dành cho quyết định/nhập liệu.
- Ưu tiên thông tin hiện trường cần dùng: vị trí, trạng thái, kích thước, hạn, ảnh và hành động. Metadata kỹ thuật nằm trong disclosure phụ; UUID/ETag/version/JSON/journal/sid/admission/snapshot không thành nội dung chính của người dùng.
- Không thêm KPI, priority, notification dot, progress hay bản đồ/GPS giả. Không giấu chức năng bắt buộc để làm màn gọn hơn. Tính nhất quán giữa role giữ bằng component và hành vi chung, không ép nghiệp vụ khác nhau thành cùng flow.
- Chữ dài có wrap hoặc disclosure rõ; không truncate trạng thái/lý do khóa/lỗi quan trọng. Mã/tên có thể ellipsize nếu có cách xem đầy đủ. Tránh fixed height chứa text động và chuỗi mã đẩy vỡ hàng.

## 3. CTA và hành trình

- Mỗi trạng thái có tối đa một hành động chính. Nút chính và tab dùng cặp màu theo mục 1A và `--dock-active` trong mẫu mới. Gold chỉ áp dụng theo token của màn native chưa chuyển đổi. Giữ CTA phụ khi có mục đích nghiệp vụ khác; không hai nút cùng chức năng, không nút không handler hoặc dẫn tới màn không giải quyết được.
- Mỗi CTA phải xác định: authority/precondition → handler → trạng thái đang làm → kết quả hoặc cách phục hồi. Busy guard chặn double tap; disabled có lý do ngắn cạnh nút và bước khắc phục có thật. Không chỉ giảm opacity hay đổi text để che logic sai.
- Giữ chuẩn bị → xác nhận gửi khi workflow yêu cầu; không tự dispatch/replay mutation đã xử lý, không thêm Undo cho mutation server đã commit. Không dùng optimistic success cho gửi/hoàn tất/phê duyệt khi chưa có evidence tương ứng.
- Navigation dùng routes tập trung và full group prefix; back/re-entry không mất form, ảnh hoặc pending command. Tránh vòng Sync → dữ liệu nhiệm vụ → offline → Sync không tạo bước tiến. Thiếu capability phải có điểm dừng với lý do, không CTA hứa gửi được.
- Khi task implement cho phép sửa UI, xử lý UI lỗi/rườm rà trong chính scope; root cause logic trước, rồi trình bày. Không chỉ ghi TODO, không tự redesign toàn app. Audit thực tế và có owner duyệt trước sửa bố cục lớn; triển khai phạm vi nhỏ.

## 4. Copy, trạng thái và offline

- Tiếng Việt ngắn, động từ cụ thể, thuật ngữ người hiện trường hiểu. Label cạnh input, đơn vị cạnh giá trị (m²/cm/m), không dùng placeholder thay label. Error có text + icon, focus field lỗi đầu tiên, giữ dữ liệu đã nhập.
- Giữ dấu tiếng Việt và chuỗi dài; định dạng ngày/giờ/số/đơn vị theo locale được hỗ trợ, timezone rõ; không suy ngôn ngữ từ GPS. Số thập phân nhập theo locale phải chuẩn hóa đúng contract, không đổi wire. Form dùng keyboard/autofill phù hợp, cho paste password/OTP; validation không chặn gõ hoặc bỏ dữ liệu, giữ helper/error khi font lớn.
- Tách loading lần đầu, refreshing có stale content, empty, no permission, offline, error và success. Skeleton chỉ lần đầu; refresh không xóa nội dung đã tải. Loading có timeout/error/retry phù hợp; không vô hạn hoặc silent failure. Retry không tự đổi immutable command.
- Upload gộp một vùng tiến độ, không toast mỗi chunk/retry. Hiển thị nguồn ảnh, thời gian/GPS thật, trạng thái local/upload/verification/submission riêng; không tick xanh khi chỉ có local hash hoặc upload 100%.

| Tình huống đã xác minh | Copy phù hợp |
|---|---|
| Draft durable local | Đã lưu trên thiết bị |
| Pending do mạng | Chờ kết nối |
| Bytes đang gửi | Đang tải ảnh |
| Chờ file verification | Đang xác minh |
| Timeout chưa rõ kết quả | Chưa xác nhận được kết quả, đang kiểm tra |
| Cần đối soát | Cần kiểm tra lại |
| Hồ sơ được server nhận đúng contract | Đã gửi hồ sơ |
| PM nghiệm thu có evidence | Đã nghiệm thu |

- Offline badge tác nghiệp hiển thị trạng thái mạng, cache timestamp thật, last API probe và khả năng gửi/queue riêng. Không dùng `navigator.onLine` làm authority, không bịa “Đã tải lúc”; chưa tải phải nói chưa có dữ liệu. API probe thành công không là durable ACK.
- Offline không tự khóa capture/form nếu downloaded capability/policy còn cho phép; cũng không mở quyền từ cached data. Khi thực sự `BLOCKED_CONTRACT`/thiếu provider/fixture, khóa action tương ứng và giải thích; không giữ blocker lịch sử nếu capability hiện tại đã thay đổi và được verify.
- Fast Track P1 cũ dùng API-146 theo đúng guard của phiên bản đó. CrewTask mới theo [bảng thao tác](../docs/design/crew-390/CREW-API.md). Chỉ thể hiện đủ điều kiện tại thiết bị khi chính sách đúng nhiệm vụ, các số đo, checklist và quyền đều đạt. Tách rõ kết quả tạm trên máy, kết quả đồng bộ và PM duyệt.
- Reporter timeline theo trạng thái thực: gửi → tiếp nhận → khảo sát/đo → sửa → nghiệm thu; không tự đánh dấu bước. Rating 1–5 sao (32dp, vùng chạm đủ), góp ý ngắn. OTP 6 ô 44×48dp, hỗ trợ focus/paste; resend theo guard/cooldown contract (mẫu 60s không tự override server).

`LOCAL_SAVED ≠ SENT ≠ FILE_VERIFIED ≠ WORK_FINISHED ≠ PM_ACCEPTED ≠ PUBLISHED`.

## 5. Android, accessibility và motion

- Safe area theo thiết bị, status/navigation bar không che nội dung/CTA. Kiểm màn nhỏ, landscape/cửa sổ thay đổi và font scaling tối thiểu 1.15; layout co giãn/wrap, scroll được nội dung dài, không khóa font scaling. Không kéo dãn card trống chỉ để lấp màn.
- Keyboard không che input/lỗi/CTA; dùng tránh bàn phím và scroll tới field focus. Giữ form khi picker chọn/cancel, blur/focus, back, unmount/restart và scope đổi theo policy. Không để kết quả picker phiên cũ ghi vào form/actor mới.
- Touch target tối thiểu 48×48dp kể cả icon/rating, khoảng cách tránh bấm nhầm. Text contrast WCAG AA; trạng thái không chỉ dựa vào màu, có nhãn/icon. Thứ tự screen reader có nghĩa, label/role/busy/disabled phù hợp.
- Vùng chạm không chồng nhau; gesture có nút thay thế, không tranh system back. Modal chuyển focus vào/ra đúng chỗ, kết quả async được đọc mà không cướp focus; thông tin quan trọng không chỉ ở toast. Contrast chữ thường ≥4.5:1, chữ lớn/icon/control ≥3:1.
- Tác nghiệp một tay, ngoài nắng, máy yếu và mạng chập chờn: ưu tiên CTA dễ với, chữ/ảnh rõ, không polling/motion tốn pin vô ích. Interruption/background/rotation không làm mất nháp hoặc tự gửi; quyền camera/GPS bị từ chối phải có hướng phục hồi hợp lệ, không bịa tọa độ/ảnh/trạng thái.
- Motion chỉ giải thích thay đổi trạng thái hoặc phản hồi thao tác: ngắn, không cản đọc/chạm, không shimmer/loop trang trí. Tôn trọng Reduce Motion; giảm/tắt chuyển động không thiết yếu, giữ phản hồi bằng text/icon/state. Không kéo mutation theo thời điểm animation kết thúc; tránh animation làm render/list chậm.
- Checkpoint UI native theo phạm vi được giao (preview Chrome kiểm riêng theo checklist): kiểm Android thực, từng CTA, loading/empty/error/offline, navigation/back, keyboard/scroll/safe area, font overflow/scaling và không mất dữ liệu; screenshot trước/sau. Không bắt buộc video. JSX/component/Node test không thay Android acceptance; chưa chạy ghi `NOT_RUN`.

## 6. Quyết định cho các màn native chưa chuyển đổi

OP-UI-05/06 giữ nguyên trong phạm vi cũ. Mẫu mới của Operator theo mục 1A–1C. Khi chuyển đổi, giữ guard, chức năng, quyền và dữ liệu của màn hiện hành đến khi có hợp đồng thay thế được xác nhận.

### Operator OP-UI-05 — owner 04/11/2026

Chỉ Home/Requests (Phase 1):

- Main card radius 20dp, dense row 12dp; margin/padding 16, gap card 12, section 24, internal 4/8/16. Không đổi token/default Card/Chip/Button.
- KPI Roboto Medium 28sp/500 tabular; Sansation chỉ thương hiệu. Surface trắng, nền/border/text theo mục 1. Gold CTA chữ tối `#1A1D20` (override có scope cho `onPrimary` mặc định).
- Shadow tối đa opacity .08/radius 18/elevation 3; không tint vàng/gradient/shimmer. MaterialIcons, touch 48dp, font scale 1.15.
- Home/Requests dùng chung task row, status API thật; không suy priority/current task. Header compact Operator không notification dot/thông báo hệ thống giả.

### Operator OP-UI-06 — owner 05/11/2026

Chỉ Detail, Gói công việc, shared task row Home/Requests; Upload chỉ evidence row/lý do khóa nộp. Không đổi KPI/filter/API/quyền/flow xác nhận lệnh:

- Rail trái 4dp: mới/giao lại/cần bổ sung/tạm hoãn → warning; đã nhận/đang làm → brandGold; hoàn tất → success; từ chối/hủy → error; đã nộp/unknown → secondary. Không suy ưu tiên/current task.
- Chip riêng Operator pastel theo status, dot 6dp + MaterialIcon + nhãn Việt; chữ primaryDark trên pastel cam, secondary trên xanh/đỏ/xám, đạt AA. Không đổi shared variant.
- Card chính 20/dense 12, padding/margin 16/gap 12; header icon vàng 16dp + title + mã 8 ký tự. Hero rail vàng chỉ mới/giao lại/cần bổ sung.
- Nhóm IN HOA, divider mảnh, info row icon vàng + giá trị Roboto Medium. UUID/version trong kỹ thuật đóng/mở; tọa độ 6 số thập phân + B/N/Đ/T theo dấu thật.
- CTA inline cao ≥52dp/radius 12/gold chữ neutral; khi có secondary tỷ lệ 1:2. Disabled opacity .5 + hộp lý do/icon thông tin. Giữ chuẩn bị → xác nhận; không tự gửi lại journal.
- Evidence chưa preview: placeholder dashed cao 150dp; tag nguồn/tên/time/GPS thật. Local hash không là VERIFIED. DTO gói công việc tại quyết định này không có file/dataset: không dựng hàng giả/gọi thêm API; chỉ thay khi current contract và scope cho phép.
- Gói công việc read-only, phạm vi đã pin nằm viewport đầu; chỉ đếm phân đoạn của ref đang xem. Upload giữ `DRONE_DATASET_BLOCK_REASON` khi capability/guard tương ứng còn thiếu; muốn mở cần verify source và authority, không tự bỏ guard.
- Không FAB/map/GPS/demo giả/đổi token default hoặc tác động Crew/Reporter. Keyboard Android và UUID upload ở Log không nằm trong nghiệm thu OP-UI-06; vẫn áp dụng gate khi task mới chạm các phần đó.

## 7. Đọc chuyên môn đúng phạm vi

Chọn theo vấn đề, không đọc cả bộ: `.agents/skills/ui-ux-pro-max/SKILL.md` cho visual direction/hierarchy/UX; `.agents/skills/expo-design-system/SKILL.md` cho tokens/shared components/consistency; `.agents/skills/expo-native-ui/SKILL.md` cho Android layout/controls/safe area/keyboard/accessibility. Chỉ mở references liên quan. Performance/list/render/animation/native dùng Vercel rule phù hợp, không compiled AGENTS/all rules mặc định. Expo plugin marketplace vẫn dùng `building-native-ui` và animation reference khi cần, tách biệt skill local.

External output là gợi ý: không áp màu/font/hero marketing/CSS/Tailwind/GSAP, Dynamic Color/Liquid Glass/native tabs hoặc package mới vào RoadGuard. Không tạo theme cạnh `src/design-tokens.ts`. Pro Max RN catalog 0.86.x phải đối chiếu source/dependency hiện tại (baseline 0.88.1); Python chỉ query chung, không dữ liệu nhạy cảm, `--persist`/`--force`/`--preview` hay installer. Redesign cần owner scope/duyệt riêng, audit mặc định read-only. Quyền nghiệp vụ/journal/draft/upload/encryption/recovery/idempotency không thay đổi chỉ để làm UI gọn.
