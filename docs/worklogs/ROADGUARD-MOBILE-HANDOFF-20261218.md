# RoadGuard Mobile R4 – Báo cáo bàn giao ngày 17–18/12/2026

**Chốt đối chiếu lúc 13:50 ngày 18/12/2026, giờ Việt Nam (UTC+7).** Tài liệu dành cho Owner và ChatGPT tiếp nhận. Phạm vi gồm điều phối, các bản sửa của Codex 1 và Anti, hai cuộc trò chuyện Codex Mobile và QA Kênh Đông, tình trạng Git, Drive, server và kế hoạch nghiệm thu. Các mã ngắn trong bảng là mã QA hoặc mã commit, không phải thông tin đăng nhập.

## 1. Kết luận cho người tiếp nhận

- **Tiếp tục trên `integration/r4@0a8863c`.** Dùng `anh-new@2b31f5ee` làm mẫu giao diện. Các sửa đổi về quyền, lưu lệnh, phục hồi và đối soát đã có trên R4. Owner ưu tiên chức năng và giữ hình đầu trang Home, Login, Profile, logo đã duyệt. Không có căn cứ để làm lại toàn bộ từ nhánh mẫu.
- **Phần code đã tiến xa hơn CP01.** Crew đã có đường mở offline, khóa quyền khi chờ xác minh, PM11 và Receiving H01. Operator đã củng cố M17/M18 và khôi phục timeline. Reporter đã xử lý tìm kiếm, phạm vi phản ánh và phục hồi bổ sung. Các commit này có trong Git local. Kiểm thử mục tiêu có nhiều lượt đạt, bộ hồi quy rộng vẫn đỏ.
- **Ba tình huống cần thêm bằng chứng hoặc hợp đồng** gồm M30 hết hạn sau khi gắn file, M08 đọc lại lượt xác minh đã bị thay, và liên kết NORMAL R4 với Safety. Chưa thể quy cả ba thành lỗi server đang chạy. Chưa có thay đổi BE mới giải quyết chúng trong mốc Git đã kiểm.
- **QA đúng GPS có 1 nhiệm vụ đã nhận và 3 nháp** theo lần đọc của nhóm fixture. Hai loại có dữ liệu là SURVEY và FIELD. MEASURE và NORMAL chờ dữ kiện thật. Owner đã hoãn kiểm điện thoại. Nghiệm thu Android, ký ảnh thật và kiểm giao diện trước/sau vẫn mở.
- **Tin mới sau báo cáo trước** — QA đã mở lại lúc 11:58. Web `goatH` có bản dựng lại giao diện PM/Giám sát `0e792331`. Mốc `anh-new` và BE `develop` vẫn như trước. Cần dùng bản Web mới khi đối chiếu nghiệp vụ liên vai trò.

## 2. Nguồn và cách truy vết

| Nguồn | Mốc đối chiếu và đường dẫn |
|---|---|
| Điều phối | Cuộc trò chuyện tạo báo cáo này. Owner quyết định ưu tiên, Codex điều phối rà kết quả, giao các phần còn thiếu và phân biệt kiểm source với nghiệm thu thực tế. |
| Codex mới — Mobile | [Mở trên máy Owner](thread://01a28518-f1b3-7f43-bb38-ad215b13ebb8?hostId=local) · CP04 trở đi, các bản sửa ba vai trò và lần kiểm Safety cuối. |
| Codex Kênh Đông hiện tại | [Mở trên máy Owner](thread://01a2850a-6357-75c2-ac96-cd36ccd8677a?hostId=local) · ba lượt chuẩn bị dữ liệu, GPS và đọc lại API. |
| Mobile | [GitHub anh-new](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/anh-new) · [bản ghim](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/2b31f5eeae41f61b316e2b83da43b598174edd04) · `D:/Do_AN_Drone/FE_AppMobile` |
| Mobile tích hợp | `integration/r4` tại `0a8863c7bc38745c82294c51232c3db8451fa6c3`. Truy vấn remote không trả ref `integration/r4`. Xem bằng `git show` trên máy Owner. Remote `main` tại `b2d4ce70`. |
| Backend | [develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/develop) · [bản ghim QA](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/54bf8afa70e4680884025bd7ee7fb25a3d31d63b) · `D:/Do_AN_Drone/RoadGuardSystem-develop` có HEAD `be3e32238db585e400add56a31eda472438b738f`. Dùng `git show 54bf8afa:<đường dẫn>` để đọc đúng bản. |
| Web | [goatH](https://github.com/tungnvse182691/FE_Drone_Web/tree/goatH) · [chênh lệch mới](https://github.com/tungnvse182691/FE_Drone_Web/compare/54621351...0e792331) · `D:/Do_AN_Drone/FE_Web`. HEAD local `2e30b0e5`, remote `main@55cc6703`, `goatH@0e79233149bfc753eb6bf967db87e8bfc39dd1be`. |
| Drive | [Thư mục chung](https://drive.google.com/drive/folders/1qP5f1YgUcNiEwSPEnyoJiHbEWskfwcL-) · [news.md](https://drive.google.com/file/d/1-Dmnz9WWvVTl2O3ZXlOCx2pM_0RdGmXa/view) · [ghi chú Mobile FE11](https://drive.google.com/file/d/1JkAS5N8ttpAKg8uw5-I1KbZh9Uydw2MX/view) |
| QA | [Health](https://roadguardsystem.tail79aea8.ts.net/health) · API `https://roadguardsystem.tail79aea8.ts.net/api/v1` · cần kết nối mạng QA phù hợp. |
| Hợp đồng | `D:/Do_AN_Drone/New_15_12/ROADGUARD-WEB-MOBILE-DOT-06-IMPLEMENT` · đọc `01-QUYET-DINH-VA-API.md`, `MOBILE/API-INDEX.md`, `MOBILE/openapi.yaml`, `WEB/API-INDEX.md`, `WEB/openapi.yaml`, `WEB/openapi.lan2-overrides.yaml`, ui-flow và overrides liên quan. [PM11 Mobile trên BE](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/54bf8afa70e4680884025bd7ee7fb25a3d31d63b/docs/handoff/2026-12-17-pm11/MOBILE) |
| Quy tắc và hồ sơ máy Owner | `D:/Do_AN_Drone/FE_AppMobile/AGENTS.md` · `D:/Do_AN_Drone/FE_AppMobile/docs/worklogs/MOBILE-UI-PARITY-CP01-20261217.md` · `D:/Do_AN_Drone/FE_AppMobile/docs/worklogs/OPERATOR-UPLOAD-NETWORK-BENCHMARK-20261213.md` · `D:/Do_AN_Drone/New_17_12/news.md` là bản cục bộ theo thời điểm. |

Các đường dẫn ổ D và `thread://` dành cho máy Owner. ChatGPT bên ngoài cần dựa vào nội dung ở đây nếu thiếu quyền GitHub, Drive, mạng QA hoặc phiên Codex. Từ mục 4, đường dẫn tương đối tính từ thư mục Mobile, trừ nơi ghi BE hoặc Web.

## 3. Cập nhật Git, Drive và server

| Giờ Việt Nam | Sự kiện | Tác động |
|---|---|---|
| 17/12 16:05 | Drive báo Web QA mở lại ở `1da39eb9` | Mốc lịch sử trước PM29. |
| 17/12 22:02 → 22:16 | PM29 chuyển sang `54bf8afa`, khắc phục 500 tổng quan PM | Bản tin ghi PM 5/5, Giám sát 11/11 dự án trả 200. Đây là kiểm tra của bên triển khai. |
| 18/12 03:22 → 03:23 | FE11 `5bcc6fc` cập nhật CORS cho cookie Web Preview | Ghi chú Mobile xác nhận giữ API, tài khoản và dữ liệu. |
| 18/12 11:57 → 11:58 | Điều chỉnh CORS cho Preview riêng, mở lại QA tại `54bf8afa` | Mốc mới nhất đọc được trong `news.md`. Lượt tổng hợp gọi `/health` nhận HTTP 200, nội dung `Healthy`. SHA triển khai lấy từ bản tin. |
| 18/12 13:50 | Kiểm remote và đọc diff Web `54621351..0e792331` | Một commit mới trên `goatH`, 20 file trong `src/api` thay đổi. Chưa xác minh bản Web đang deploy có trùng commit này. |

**Delta Web liên quan Mobile.** Đọc tại ref Web `0e792331` bằng `git -C D:/Do_AN_Drone/FE_Web show 0e792331:src/api/services/crewTaskService.ts` vì checkout Web local ở mốc khác. `src/api/services/crewTaskService.ts` bổ sung tiêu đề, tên Crew, revision, phiên bản policy, ảnh xem trước, bộ lọc và tra metadata theo đúng task/result/project. `pm12FlightService.ts` kiểm lại nhiệm vụ trước lệnh, chỉ xét chặng thiếu của nhiệm vụ ACCEPTED và loại clip VALIDATING, SYSTEM_RETRY, SYSTEM_ERROR khỏi nhóm đề nghị bổ sung. Khi test cần so mã và kết quả Crew sau W23, chặng và clip sau PM yêu cầu bổ sung. Quyền PM/Giám sát thuộc Web. `repairSafetyService.ts` không có diff trong khoảng này. Các thay đổi Web trên chưa cung cấp cầu nối Safety R4.

Lượt này đối chiếu hai tài liệu Drive nêu trên, Git và health. Trạng thái từng tài khoản và nhiệm vụ bên dưới lấy theo thời điểm đọc đã ghi trong các cuộc trò chuyện, chưa truy vấn lại bằng phiên đăng nhập mới. Trước mọi thao tác ghi cần đọc lại quyền, trạng thái tuyến và hạn.

## 4. Điều phối và lịch sử bàn giao

| Giai đoạn | Việc giao và quyết định sau kiểm tra |
|---|---|
| 17/12 · Codex 1 | Giữ player B6.1 `85478a9`, timing `8b05cbb` và WIP. Một PUT đồng thời là cấu hình đang dùng. Chưa có phép đo đối chứng hai PUT cùng fixture. |
| 17/12 · Operator | Sau `be2f1c9`, màn tạm dừng trống vì thẻ tiến trình bị bỏ. Owner yêu cầu lấy lại UI nhóm trưởng. Anti khôi phục timeline bốn bước `c782eb4`, bố cục bốn thẻ và trạng thái M19 `73f6805`. Đồng bộ đã chỉnh tại `a2a9e64`. |
| CP01 · Anti | Đối chiếu `73f6805` với `2b31f5ee`. Owner giữ các màn đã duyệt, chuyển ưu tiên sang chức năng. Rà cả Reporter và Operator sau khi Crew chiếm nhiều lượt. |
| CP02–03 · Anti | Sửa lỗi nhận nhiệm vụ, hợp đồng lỗi, mở nhanh offline và trạng thái tìm kiếm. Review phát hiện thời gian chờ M01 và quyền trong lúc M02 chậm cần kiểm riêng. |
| CP04 · Codex Mobile | Giao chung offline, PM11, H01 và kiểm Safety. Sau lượt đầu còn WIP, yêu cầu đối chiếu hồi quy và chốt theo đơn vị. Ba commit `a37b0e6`, `48cd1bf`, `13e6294`. |
| CP05–06 · Codex Mobile | Soát phục hồi và UI, sửa UUID bản nháp, thao tác khi bị thu hồi, sửa test lịch sử. Sau đó rà các lối vào từ thông báo và bản đồ. |
| Rà ba vai trò | Gộp các lỗi liên quan quyền, biên nhận, tìm kiếm và nhãn PM13. Đối chiếu test cũ với màn đang chạy, kiểm thêm Reporter và Operator. HEAD cuối `0a8863c`. |
| Kênh Đông · song song | Kiểm GPS Samsung, đối chiếu Web/BE, dùng API có quyền để lập nháp và đọc lại. Hai phản ánh mới của Owner tạo thêm một FIELD hai điểm. |
| Kiểm Safety cuối | Kiểm nhánh `r4=1` ngay trên `anh-new`, đối chiếu W28, API ảnh và phân công. Không có commit Safety. Owner yêu cầu tự kiểm Drive và server trước khi liên hệ nhóm trưởng. |

### 4.1 Crew

- **M01–M03.** `b63909c`, `a72b7f7`, `88f1429` Việt hóa lỗi, giữ issues, mã gốc kể cả 503/412/428, hỗ trợ `X-Correlation-ID` và kiểm dạng dữ liệu. `17de6ff`, `b84f744` lọc loại, mã, tìm kiếm và điều kiện đo. Khi nhận cần M05/M06 hợp lệ trước M03 online. Lệnh chưa rõ kết quả cần M02 đối soát trước khi phát lại.
- **Offline và thu hồi.** `141ed5e`, `543f108` đọc gói sớm, phân biệt lỗi kho và checksum, thêm mở nhanh. `48cd1bf` cho hiện bản đã tải trong khi M01 chờ, giới hạn chỉ đọc khi M02 đang xác minh, kiểm quyền offline và chặn phân công cũ khi bị thay. `1dd6ed6` lưu kết quả quyền từ thông báo và bản đồ. Nếu cả SQLite và SecureStore cùng không ghi được, chặn trong tiến trình hiện tại và cần M02 online sau restart để xác minh. Ca `46HZQ` trên Samsung vẫn cần tái hiện.
- **Thao tác hiện trường.** `12f65d6`, `3ece907`, `7f292b2` xử lý hoàn tất multipart bị từ chối, tiếp tục xác minh và thống nhất tiến độ. `d384b83`, `cbe4c48`, `3383c06`, `6c5b3a0`, `e75e22b` chỉnh chi tiết vòng, bàn phím, GPS trước lưu, flash, điều hướng và phục hồi.
- **PM11 Incident.** `13e6294` gắn báo sự cố với BEFORE đã khóa và biên nhận M07 đủ điều kiện. M08 trả sự cố và action hiện hành. PM yêu cầu xác minh thì Crew chụp mới 3–5 ảnh `CURRENT_CONDITION` đúng `verificationAttemptId`. Lưu lệnh trước POST, đối soát đúng lượt và bộ ảnh. Sự cố mở chặn kết thúc theo điều kiện M09/M10. Fast Track sửa nhanh là nhánh nghiệp vụ riêng, cần policy và dữ kiện thật.
- **H01 và Notifications.** `a37b0e6` nối màn tiếp nhận qua thông báo, xác nhận theo nguồn đã lưu và đọc lại ACK đúng người. `e2c1b62` khi `assignment_revoked` ẩn Xem nhiệm vụ, giữ Đánh dấu đã đọc. Danh sách rỗng mới chứng minh được đường đọc.
- **Bản nháp.** `4ababb1` ẩn UUID trong danh sách và chi tiết. `e7a5803`, `a78969e` kiểm Xem bản lưu gốc theo phiên, chỉ đọc. Route `field-review` đã loại khỏi R4. Phải giữ chứng cứ, bản ghi cũ, journal và khóa ký.
- **Đường dẫn chính** — `app/(crew)/tasks.tsx`, `wo-detail.tsx`, `sync.tsx`, `notifications.tsx`, `receiving.tsx` cùng thư mục. `src/hooks/useCrewR4TaskFlow.ts`, `src/api/crewTaskR4Api.ts`, `src/api/problemDetails.ts`, `src/components/crew/CrewR4TaskWorkflowPanel.tsx`, `src/components/crew/CrewLocalDraftPanel.tsx`.

### 4.2 Operator B6, B6.1 và PM13

- `c921c57`, `0d1366a`, `44fd12e`, `a381abd`, `571b21d`, `85478a9` xử lý phiên bản hiện hành khi hoàn tất, tiến độ byte ACK, đọc lại nhiệm vụ, preview, tua và mở upload đã lưu từ Đồng bộ. `8b05cbb` đo thời gian đọc, PUT, journal và API. Tiến độ truyền không được tính trước khi có ACK.
- `9317a76`, `316120d`, `d4f6c85` liên quan ngày Việt Nam, thu hồi quyền, `missionCode`, tìm kiếm, lịch nhiệm vụ, nhãn dải và độ phủ chưa có dữ liệu. `6618662`, `7158086`, `f11ffdf` củng cố M17 lưu lệnh nhận/từ chối, M16 kiểm nguồn preview, M18 kiểm chặng và đối soát biên nhận. Khi kiểm lại cần thử lý do từ chối 1–1000 ký tự, đổi quyền, timeout và reload.
- **Bằng chứng Note20 cũ của Codex 1.** Đã ghi phần 1–5, dừng trước ACK phần 6. M28 trả UPLOADING, tiếp tục từ phần 6 tới 21/21 ACK. M27 trả 202, M28/M29 trả 200 VERIFIED cho MP4 169.632.268 byte. M18 trả 202 VALIDATING. M19 còn `complete=false`. Giữ nguyên clip này, không gửi lại. Đây là ba kết quả khác nhau về tệp, tiếp nhận và độ phủ. AI cần trạng thái riêng.
- **Còn kiểm** — cache đọc đúng quyền, mở lại nguồn MP4 sau reload khi còn quyền và checksum trùng, pause/resume, `REPLACE_VIDEO` đúng `replacesClipId`, bay bù dùng chặng con, `planMode`, M19 và quyền preview. Các commit trên chưa chứng minh toàn bộ ma trận đã chạy trên máy.
- **Đường dẫn** — `app/(drone)/upload.tsx`, `app/(drone)/sync.tsx`, `app/(drone)/requests.tsx`, `app/(drone)/request-detail.tsx`, `src/api/droneB6Api.ts`, `tests/drone-b6-p04-p1-tdd.test.cjs`.

### 4.3 Reporter và phần dùng chung

- `eea6f20`, `9720dee`, `3dda7ab` thêm `reportCode`, tìm kiếm server, phân trang, phân biệt chưa có phản ánh với không có kết quả và hủy bộ đếm cũ khi đổi phiên. `d4f6c85`, `e6e3ba5`, `3b0ff8f` siết nhãn và mã PM13 trên các vai trò.
- `ef886f0`, `181af2d` đối soát lệnh bổ sung theo yêu cầu W09, chặn sai Report và lối vào không đủ điều kiện. `f1e13b2` làm rõ phục hồi ảnh đã xác minh và kiểm luồng chụp hiện hành. Khi nghiệm thu cần bảo đảm M14 sử dụng đúng `reportId` và If-Match của M12, W09 tách khỏi M13, GPS từ CAPTURE đầu tiên, trạng thái từ `publicStatus` và ảnh hoàn công đúng Report.
- **Đường dẫn** — `app/(reporter)/track.tsx`, `app/(reporter)/report.tsx`, `app/(reporter)/report-detail.tsx`, `app/(reporter)/report-supplement.tsx`, `app/(reporter)/uploads.tsx`. Test tham chiếu route `capture.tsx` đã xóa phải được so với luồng hiện hành trước khi đổi kỳ vọng.

## 5. UI so với anh-new và phần Owner giữ lại

CP01 tại `73f6805` ghi 68 mục gồm 7 MATCH, 12 OWNER_APPROVED, 33 ADAPTED, 0 RESTORE, 3 GAP, 7 LEGACY, 3 NEW_BE, 2 NEED_OWNER_REVIEW và 1 UNKNOWN. Đây là phân loại lịch sử. C14 liên quan lỗi M03, C15 liên quan PM11, C05 mở offline, R07 tìm kiếm Reporter, C17 bản nháp và C16 Safety. Các mục đã được xử lý hoặc xác định giới hạn như mục 4 và 7.

**Đính chính số liệu.** CP01 kiểm 34 route hiện hành và 14 route được ghi là đã loại. `git diff --stat 2b31f5ee HEAD -- app` hiện ghi 43 file khác biệt, `--no-renames --diff-filter=D` ghi 13 file xóa gồm Crew 9, Operator 3, Reporter 1. Receiving đã được nối lại trong giai đoạn sau. Số file Git và số mục audit có cách đếm riêng. `RESTORE=0` tại CP01 không chứng minh giống từng pixel.

| Phạm vi | Kết luận duyệt source |
|---|---|
| Home, Login, Profile, logo | Giữ phần Owner duyệt tại `31cbc48`, `adb624b`, `e0e6fd7`, `1830963`, `1d0489f`, `3a4dfe0`, `ab8735e`. |
| Crew | Danh sách giữ cấu trúc thẻ và lọc. Chi tiết, cảnh báo, quyền offline, recovery và H01 điều chỉnh theo R4. |
| Operator | Kế thừa bốn thẻ và timeline bốn bước. Tiến độ, trạng thái máy chủ, phục hồi và CTA phụ thuộc dữ liệu thực. |
| Reporter | Kế thừa giao diện, thay đổi tìm kiếm, nhãn mã, trạng thái rỗng, ảnh và bổ sung theo phạm vi Report. |
| Nghiệm thu hình ảnh | Cần ảnh sáng/tối và máy thật cho các màn đã đổi, kiểm safe area, bàn phím, cuộn và nút cuối. Owner để sau. |

## 6. Kênh Đông – dữ liệu đã tạo và lộ trình dùng được

**Kết quả định vị.** Lúc 00:34 và 00:44 ngày 18/12, Codex QA đọc ADB trên Note20 SM-N980F, GPS giả lập `10.949056, 106.492300`, sai số báo 1 m. GeoJSON `[106.492300, 10.949056]`. Qua 11 dự án và 9 hình học, vị trí khớp Tuyến Note20 tại lý trình 159,81 m của `QA-GPS-NOTE20-1217`, project `ac7e58bc-2345-4331-8a35-582790bea4b0`. Tuyến mang tên Kênh Đông cách 24,46 km. Tọa độ lúc bấm chụp trong app vẫn NOT_RUN.

| Mã | Loại, nguồn | Trạng thái lần đọc | Hạn giờ Việt Nam | Mục đích |
|---|---|---|---|---|
| `RQFQP` | SURVEY có sẵn | ACCEPTED, giữ tuyến lúc 01:04 | 19/12 17:00 | Dùng đầu tiên để kiểm offline và khảo sát thật. |
| `94WLC` | SURVEY mới | DRAFT, W19 201, W17/W18 200, chưa có phân công | 24/12 17:00 | Thử nhận hoặc từ chối khi được giao. |
| `CKJ4T` | FIELD mới, Report `MLURT`, Case `QT79R` | DRAFT, một điểm | 24/12 17:00 | Ưu tiên giao khi tuyến rảnh. |
| `CGGVJ` | FIELD mới từ hai Report Owner vừa tạo | DRAFT, hai điểm riêng | 24/12 17:00 | Kiểm nhiều điểm trên cùng chuyến sau CKJ4T. |

**Hai điểm của CGGVJ.** `6F35R` → `LDLPX` → `967ab636-d43a-4eeb-a2d1-b89c56a18cbe`. `FJ4UN` → `9ZXYK` → `675e1882-9578-40e1-8508-de0cad420ece`. Hai ảnh CAPTURE riêng cùng tọa độ QA, cách tim tuyến khoảng 2 cm. W08 trả 200 ROUTED cho từng Case, W37/W10 đọc lại 200, W19 tạo 201, W18 xác nhận đủ hai điểm. Ảnh nguồn chưa xác nhận có hư hỏng. Tổng cộng ba nháp mới, không phát sinh W20 mới trong các lượt này.

**M01 của Crew đã kiểm trước đó** có năm SURVEY gồm `RQFQP` và `46HZQ` Bình Minh 24,02 km, `AQJKU` Đường Ven Sông 22,73 km, `WQZRU` tuyến thử Kênh Đông 24,46 km đều ACCEPTED, cùng `9AW9R` Cầu Tre 23,59 km OFFERED đã quá hạn ngày 17/12. `46HZQ` phù hợp kiểm đọc gói cũ. M02 của `9AW9R` đọc được nhưng M05/M08 trả 409 trong lần thử. M05 thiếu deviceId ở trạng thái OFFERED nên chưa đủ kết luận lỗi BE. Nháp PM chưa giao sẽ chưa xuất hiện trong M01.

### 6.1 Thứ tự nghiệm thu phụ thuộc dữ liệu

1. Đọc lại W17/W18, M01/M02 của `RQFQP`, kiểm gói M05/M06. Dùng phân công đang nhận. Thử mở khi mất mạng, mạng chậm, reload, khôi phục và đối soát. Nếu thực tế không có lỗi thì M09 dùng `zeroFindings=true` và danh sách rỗng. Nếu có lỗi, ghi nhận thật, 3–5 ảnh mỗi bộ, Capture V3 → M31/M30 → M07, đối soát M08 trước khi kết thúc.
2. Chỉ sau khi W17 xác nhận nhả tuyến và W40 xác nhận Crew đủ điều kiện, PM mới giao `CKJ4T` bằng W20. Xác minh M05/M06 trước M03 online. Chụp ảnh mới từng điểm, kết luận thực tế, đồng bộ và M09. Làm tương tự cho `CGGVJ` khi tuyến lại rảnh. Dùng `94WLC` khi cần thêm lượt SURVEY.
3. Nếu có hư hỏng đủ điều kiện, PM duyệt kết quả W23, kiểm W10/W14 và tạo Defect qua W15. MEASURE cần lỗi Verified đo được, đúng đoạn, còn bảo hành và không có kết quả đo đang chờ duyệt. W14 ghi nhận 0 lỗi lúc kiểm. `MEASURE_ONLY` chỉ đo.
4. NORMAL cần số đo, hậu kiểm và phương án thật. W24 lúc kiểm có 0 hồ sơ. PM trình W25, Supervisor quyết định W27, PM giao W28. Thử nhiều dòng ACCEPT, REWORK, VERIFY_AGAIN, đổi vòng và kiểm M10/W30/W31. Fast Track dùng policy V1 khi đủ điều kiện, kiểm tách biệt với PM11. Đợt chỉ Fast Track theo W25/W26 rồi W31.
5. PM11 cần nguồn đủ điều kiện và yêu cầu xác minh của PM. H01 cần SUPPLEMENT hợp lệ từ FieldReview hoặc RepairReview. Lần đọc H01 trả 200 với 0 yêu cầu. Safety H4 cũng chưa có package khả dụng. Không lập kết luận thực địa hoặc duyệt thay Owner để tạo dữ liệu.

## 7. Ba giới hạn kỹ thuật và bằng chứng cần để đóng

Đường dẫn BE dưới đây tính từ `D:/Do_AN_Drone/RoadGuardSystem-develop` tại `54bf8afa`. `Repo/` viết gọn cho `RoadGuardSystem.Repositories/Implementations/` trong bảng này.

| Tình huống | Phát hiện và cách xử lý hiện tại | Điều kiện để đóng |
|---|---|---|
| M30 hết hạn | `src/api/crewR4EvidenceUpload.ts:164`. Khi admission đã gắn FileId, restart yêu cầu phiên FAILED còn hạn, tạo mới cũng bị chặn. BE `Repo/Files/UploadPersistenceService.Offline.cs:99` và `Repo/Offline/OfflineAdmissionValidator.cs:490`. Giữ file, ánh xạ và lệnh gốc. | Xác minh cơ chế gia hạn hoặc cấp lại có thẩm quyền cho cùng file, thử mất mạng qua thời hạn và đối soát sau restart. Đây là upload ảnh Crew, khác upload MP4 B6. |
| M08 lượt cũ | `src/api/crewR4IncidentJournal.ts:139`. PM thay `verificationAttemptId` trước khi máy đọc lại thì ảnh lượt trước biến mất khỏi bản chiếu hiện hành. BE `Repo/Inspections/FieldInspectionWorkflowRepository.CrewIncidents.cs:204` và `FieldInspectionWorkflowRepository.CrewFinish.cs:52`. Phát lại nguyên lệnh có thể trả biên nhận nếu còn quyền, nhưng việc đọc độc lập lượt cũ chưa có bằng chứng. | Tra đúng incident, attempt, assignment, round và bộ ảnh. Thử mất phản hồi, PM mở lượt kế, kiểm journal cũ không được gán sang lượt mới. |
| NORMAL R4 → Safety | W28 tạo CrewTasks, NormalRepairPackages, NormalRepairRounds và RoundItems. H4 dùng RepairPackages, RepairItem, RepairFieldTaskBinding và FieldInspectionAssignment. `Repo/Inspections/FieldInspectionWorkflowRepository.NormalDispatch.cs:57`, `FieldInspectionWorkflowRepository.CrewTasks.cs:330`, `Repo/Repairs/RepairSafetyRepository.cs:357` và `:429`. | Cần liên kết do server cấp theo từng dòng, đúng task, assignment, round, package, itemId, bindingId, itemVersion, actions và ảnh được chấp nhận. Kiểm sai Crew, đổi vòng, thu hồi, ETag cũ và mất phản hồi. |

### 7.1 Vì sao chưa gắn thẳng Crew Safety

`anh-new` đã dùng `CrewR4TaskWorkflowPanel` cho `r4=1` tại `app/(crew)/wo-detail.tsx:100`. `CrewRepairFacts` ở dòng 443 thuộc luồng cũ lấy `repairContext` qua API-080 `field-inspection-tasks` trong `src/api/crewSafetyWorkflow.ts:77`. `e6d5951` chuyển sang chỉ dùng R4. Đối chiếu trực tiếp `src/components/crew/CrewSafetyInstallation.tsx`, `CrewSafetyCheck.tsx`, `CrewSafetyAcknowledgement.tsx` với `2b31f5ee` trả diff rỗng. Nhận định ban đầu rằng R4 tự tạo panel thay toàn bộ Safety cần được đính chính theo hai nhánh xử lý này.

BE `RoadGuardSystem.API/Controllers/RepairSafetyController.cs:15` có `GET /api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures`. PM tạo và giải quyết biện pháp. Crew được phân công ghi nhận lắp đặt, kiểm tra và xác nhận. Check cần `evidenceLinkId` đã xác minh mục đích MEASUREMENT khớp binding. Web `D:/Do_AN_Drone/FE_Web/src/api/services/repairSafetyService.ts` có caller theo item. `temporary-safety-obligations` cũng cần đúng ngữ cảnh item. M02/M05/M08 R4 chưa cung cấp đủ liên kết này. `defectId`, `fileId` hoặc `packageId` riêng lẻ không thể thay thế. Khi có hợp đồng hợp lệ, tái dùng ba component trên. Chưa yêu cầu nhóm trưởng can thiệp.

## 8. Kết quả kiểm thử và giới hạn nghiệm thu

Các số sau lấy từ báo cáo của từng lượt chạy. Một test có thể xuất hiện trong nhiều lượt. Không cộng các hàng để suy ra tỷ lệ đạt cuối cùng.

| Lượt | PASS | FAIL hoặc phần chưa kiểm |
|---|---|---|
| Codex 1 · benchmark | Typecheck, diff, 83/83 mục tiêu trên snapshot và working tree | Full khi đó 2.616 đạt / 764 lỗi. Chưa có benchmark 2 PUT hợp lệ. |
| CP04 đầu | Typecheck, diff, 140/140 mục tiêu | Full 2.668 đạt / 751 lỗi. Có tham chiếu file cũ, chưa phân loại hết. Các lượt full tiếp theo có chênh lệch, chưa giải thích hết. |
| CP05 | Typecheck, 126/126, diff và quét bí mật | C10BC 78 đạt / 3 lỗi thiếu `CrewOfflineFieldTask.tsx`. Lượt bổ sung 103 đạt / 46 lỗi. Lượt bản nháp 60 đạt / 1 lỗi kỳ vọng Mở hồ sơ, sau đó cập nhật test CP06. |
| CP06 | 157/157, gồm 61/61 bản nháp và đồng bộ, typecheck, diff, quét bí mật | Android, HTTP live và full tại checkpoint này NOT_RUN. |
| Rà tích hợp ba vai trò | 356/394 trong 19 file | 38 lỗi gồm 31 Crew lịch sử, 6 Reporter `capture.tsx`, 1 `operator-task-view.ts`. Ba lỗi C10BC nêu riêng. Cần kiểm từng kỳ vọng còn giá trị. |
| Bổ sung sau rà | 24 Crew và 4 Reporter đạt. Có kết quả trước cho 16 M14/W09 và 45 Operator B6. `0a8863c` kiểm M01/M02 hiện hành 3/3. | Các lượt chọn lọc chưa chứng minh 38 lỗi đã hết. Cần kiểm hành vi mất focus trên Android. |
| Safety cuối | Đối chiếu nguồn, caller, diff ba component và index | Không có sửa runtime. HTTP Safety thật, Android, native signer, build và full tại HEAD chưa nghiệm thu. |
| Lượt soạn tài liệu | Đọc hai chat, kiểm Git, Drive, Web và health | Không chạy lại test app, APK hoặc luồng ghi QA trong lượt Markdown. |

**Tiêu chí tiếp nhận.** Đóng từng lỗi bằng test đúng đường vào hiện hành và ghi SHA, môi trường, kết quả. Với test cũ, xác định phần nghiệp vụ còn phải giữ trước khi thay assertion. Phân biệt lỗi do thiếu fixture với lỗi hợp đồng. Khi trở lại Samsung, kiểm đổi tài khoản, thu hồi quyền khi mạng chậm, khởi động lại sau timeout, ảnh ký thật, CTA và ảnh trước/sau ba vai trò. Giữ mọi lệnh UNKNOWN, bản nháp, MP4 và dữ liệu lịch sử. Không tự gửi lại clip đã tiếp nhận.

## 9. Việc còn lại theo thứ tự đề xuất

1. **Có thể làm trên máy ngay** — rà 38 lỗi tích hợp và C10BC theo caller thực tế, tái sử dụng test mới, xác định lỗi runtime còn tái hiện. So Web mới với Crew W23, mã kết quả và Operator bổ sung chặng. Giữ quyền phân tách Web/Mobile.
2. **Phụ thuộc nguồn BE** — theo dõi đúng ba tình huống ở mục 7. Chỉ triển khai phần có contract đã xác minh. Không suy đoán ID hoặc mở lại API lịch sử.
3. **Khi Owner mở lại QA thiết bị** — đọc lại hạn và tuyến, ưu tiên RQFQP → CKJ4T → CGGVJ, rồi dùng kết quả đủ điều kiện tạo MEASURE/NORMAL. Kiểm H01, PM11, Reporter bổ sung và Operator bằng fixture riêng. Nghiệm thu hình ảnh sau khi có dữ liệu.
4. **Bàn giao Git** — trước khi viết báo cáo có 0 tracked thay đổi, 0 staged và 9 untracked cũ. Lượt này thêm duy nhất file Markdown này. Đã cập nhật ref theo dõi `origin/goatH` của Web để đọc diff. Giữ checkout, không tự push, merge, tạo APK hoặc xóa WIP.

## Phụ lục – Nhật ký 52 commit Mobile trong khoảng báo cáo

Trích Git local theo thứ tự thời gian lịch sử nhánh, gồm 28 commit ngày 17/12 và 24 commit ngày 18/12. Tiêu đề gốc để tra bằng `git show <SHA>`. Danh sách thể hiện thay đổi trong nhánh, không quy toàn bộ công việc cho một người.

```text
2026-12-17 00:33:35 +0700 5fbdfe4 chore(profile): remove unused light and dark cover assets
2026-12-17 00:45:05 +0700 17de6ff fix(crew): filter M01 lists by R4 task kind
2026-12-17 02:09:00 +0700 c921c57 fix(drone): recover B6 completion with the current upload version
2026-12-17 02:16:55 +0700 0d1366a feat(drone): show acknowledged B6 upload progress
2026-12-17 02:32:05 +0700 44fd12e test(drone): align B6 UI fixture with M28 version readback
2026-12-17 10:20:48 +0700 a381abd feat(drone): integrate B6.1 mission readback and clip preview
2026-12-17 11:08:21 +0700 12f65d6 fix(crew): recover rejected multipart completion
2026-12-17 11:14:24 +0700 d384b83 fix(crew): show current-round assignment details
2026-12-17 11:31:15 +0700 3ece907 fix(crew): show upload progress and resume evidence verification
2026-12-17 11:37:02 +0700 cbe4c48 fix(crew): keep task forms visible above the keyboard
2026-12-17 11:54:11 +0700 3383c06 fix(crew): check R4 capture location before saving evidence
2026-12-17 11:54:17 +0700 7f292b2 fix(crew): use a single submission progress indicator
2026-12-17 11:58:20 +0700 6c5b3a0 fix(crew): restore flash control in the R4 camera
2026-12-17 12:40:17 +0700 e75e22b fix(crew): restore R4 task navigation and recovery views
2026-12-17 12:40:17 +0700 571b21d fix(operator): expose saved B6 uploads in sync
2026-12-17 15:09:46 +0700 85478a9 feat(operator): add B6 preview seek controls
2026-12-17 15:42:02 +0700 8b05cbb chore(operator): instrument B6 upload timings
2026-12-17 16:57:21 +0700 a2a9e64 style(operator): align sync screen with Warm Minimalism overview
2026-12-17 16:57:21 +0700 acf47c7 style(crew): restore sync overview card and initial loading state
2026-12-17 16:57:21 +0700 eea6f20 feat(reporter): integrate PM13 reportCode labels and server search pagination
2026-12-17 16:57:22 +0700 9317a76 feat(r4): add B08/B09 Vietnam midnight refresh, 403 revocation, and B6.1 Home metadata
2026-12-17 17:13:22 +0700 b84f744 feat(crew): finalize R4 measurement rules, PM13 taskCode/search, and B08/B09 DateOnly warranty
2026-12-17 17:15:26 +0700 316120d feat(operator): finalize B6 strip labels, PM13 missionCode/search, B08/B09 refresh, and coverage null handling
2026-12-17 17:15:26 +0700 be2f1c9 feat(operator): restore compact UploadTransferRate, remove part detail, and avoid loading on buffered seek
2026-12-17 17:16:39 +0700 79ec8df fix(r4): align uploadRateSample and crewTaskKindPresentation types
2026-12-17 18:13:30 +0700 6618662 fix(operator): close M17 response journal, M16 preview binding, and M18 receipt GAPs
2026-12-17 22:47:25 +0700 c782eb4 feat(operator): restore 4-step leg timeline card on B6 upload screen per anh-new
2026-12-17 23:04:04 +0700 73f6805 fix(operator): restore anh-new 4-card upload layout, sync M19 state, recovery labels, and dedupe ACK
2026-12-18 00:05:33 +0700 b63909c fix(crew): localize M03 errors, preserve issues and X-Correlation-ID fallback (CP02)
2026-12-18 00:17:02 +0700 a72b7f7 fix(crew): align CrewTaskIssue schema, clean error copy and M02/M03 shape guards (CP02B-1)
2026-12-18 00:17:03 +0700 e7a5803 test(crew): update retained draft presentation test for R4 read-only contract (CP02B-2)
2026-12-18 00:17:03 +0700 9720dee fix(reporter): distinguish search/filter empty states from account empty on track (CP02B-3)
2026-12-18 00:32:09 +0700 141ed5e fix(crew): hydrate valid offline bundle promptly, distinguish storage/checksum errors and validate M02/M05 shapes (CP03-1)
2026-12-18 00:32:10 +0700 543f108 feat(crew): add scoped offline task quick-open on Tasks tab and fix read-only draft copy (CP03-2)
2026-12-18 00:32:10 +0700 88f1429 fix(crew): preserve original BE error code on 503/412/428 in classifyCrewR4Error (CP03-3)
2026-12-18 00:32:11 +0700 3dda7ab fix(reporter): scope debounced search by session and cancel stale timer on account switch (CP03-4)
2026-12-18 01:53:32 +0700 a37b0e6 fix(crew): reconcile receiving acknowledgments against saved source
2026-12-18 01:55:21 +0700 48cd1bf fix(crew): persist offline assignment authority and fence recovery
2026-12-18 01:55:52 +0700 13e6294 fix(crew): reconcile incident evidence and multipart recovery
2026-12-18 02:32:21 +0700 4ababb1 fix(crew): hide task UUID in retained draft labels
2026-12-18 07:43:10 +0700 e2c1b62 fix(crew): reconcile access status when opening a notice
2026-12-18 07:43:16 +0700 a78969e test(crew): verify retained drafts open read-only
2026-12-18 08:01:30 +0700 1dd6ed6 fix(crew): persist M02 authority from notifications and map
2026-12-18 08:20:06 +0700 7158086 fix(operator): revalidate and reconcile clip attachment
2026-12-18 08:25:04 +0700 f11ffdf fix(operator): persist and reconcile mission responses
2026-12-18 08:25:13 +0700 d4f6c85 fix(mobile): align R4 search and mission calendar with server data
2026-12-18 08:25:58 +0700 ef886f0 fix(reporter): reconcile supplement commands and W09 lineage
2026-12-18 08:48:31 +0700 181af2d fix(reporter): enforce report scope and supplement entry guards
2026-12-18 09:21:30 +0700 e6e3ba5 fix(mobile): align crew and operator PM13 labels
2026-12-18 10:32:31 +0700 3b0ff8f fix(mobile): validate PM13 codes across R4 screens
2026-12-18 10:32:44 +0700 f1e13b2 fix(reporter): clarify verified photo recovery and cover current capture
2026-12-18 10:32:50 +0700 0a8863c test(crew): exercise the current M01 and M02 screens
```
