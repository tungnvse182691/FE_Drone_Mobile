# RoadGuard Mobile R4 | Bàn giao điều phối 18–19/12/2026

Chốt dữ liệu Git lúc 14:49 ngày 19/12/2026, giờ Việt Nam. Phạm vi từ 00:00 ngày 18/12. Bản này dùng để tiếp quản ngay cả khi không mở được chat cũ. Các mã nhiệm vụ, phản hồi HTTP và số đo là bằng chứng tại thời điểm test. Phải đọc lại trạng thái trước khi hành động.

## 1. Đọc trước khi làm

- Anh là Owner. Em là đầu mối PM kỹ thuật, đọc code và kiểm chứng độc lập trước khi giao việc. Báo bằng tiếng Việt, nói rõ nguyên nhân, ảnh hưởng, ai làm, bằng chứng và phần chưa kiểm. Tránh xác nhận lại việc anh đã duyệt.
- **Ưu tiên bảo toàn máy local.** Mobile có 980 commit tính cả lịch sử HEAD, 36 commit trong kỳ, 150 commit riêng so với main. Ngoài Git còn 20 file tracked đã sửa (+2100/−330 dòng) và 10 file chưa theo dõi trước khi thêm tài liệu này. Đọc cả working tree. Không lấy bản GitHub thay code trên máy.
- **Chưa đủ điều kiện kết luận sẵn sàng tích hợp.** main là tổ tiên của HEAD tại mốc đo (0 phía main, 150 phía HEAD). Có thể fast-forward xét riêng lịch sử. WIP, hồi quy và nghiệm thu thiết bị vẫn phải xử lý riêng. Không tự merge hay push.
- **Việc gần nhất** là phân biệt nhãn danh sách Operator, kiểm M19 sau nộp clip, thời gian bắt đầu gửi và tua video. Crew còn cần xác minh nhận nhiệm vụ, ngoại tuyến, ảnh và hai luồng chưa test đủ. Chưa được coi mọi màn đã giống anh-new.

## 2. Bản đồ Git và máy Owner

Đã đọc remote bằng git ls-remote. SHA remote cho biết nguồn Git, chưa chứng minh phiên bản server đang chạy.

| Kho | Thư mục và checkout thực | Nguồn cần đọc |
|---|---|---|
| [Mobile](https://github.com/tungnvse182691/FE_Drone_Mobile) | D:/Do_AN_Drone/FE_AppMobile · integration/r4 · caa5f18701f0e09b99095f1e93e1cb45e83ebf54 | [main](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/main) b2d4ce70b7bc5b49fe79d4c1f54527097b2d138e · [anh-new](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/anh-new) [2b31f5ee](https://github.com/tungnvse182691/FE_Drone_Mobile/tree/2b31f5eeae41f61b316e2b83da43b598174edd04) · không thấy remote integration/r4 |
| [Web](https://github.com/tungnvse182691/FE_Drone_Web) | D:/Do_AN_Drone/FE_Web · tung · 2e30b0e5c13c8886c3f0e9d5aa6e8ef331701a60 | [goatH](https://github.com/tungnvse182691/FE_Drone_Web/tree/goatH) 0e79233149bfc753eb6bf967db87e8bfc39dd1be · [main](https://github.com/tungnvse182691/FE_Drone_Web/tree/main) 55cc6703cd69693f25f1b72b6ad9a683594e3efd · [tung](https://github.com/tungnvse182691/FE_Drone_Web/tree/tung) 6644837bb5bb0a042369050fb31ff1b0ab5b7c56 |
| [Backend](https://github.com/HoangAnhVu2207/RoadGuardSystem) | D:/Do_AN_Drone/RoadGuardSystem-develop · develop · be3e32238db585e400add56a31eda472438b738f | [develop](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/develop) tại [54bf8afa](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/54bf8afa70e4680884025bd7ee7fb25a3d31d63b) khác local. Dùng git show tại SHA, giữ checkout nguyên trạng. |

Remotes origin chính xác theo thứ tự Mobile, Web, BE

```text
https://github.com/tungnvse182691/FE_Drone_Mobile.git
https://github.com/tungnvse182691/FE_Drone_Web.git
https://github.com/HoangAnhVu2207/RoadGuardSystem.git
```

### Tài liệu và nguồn đối chiếu

- [Drive chung](https://drive.google.com/drive/folders/1qP5f1YgUcNiEwSPEnyoJiHbEWskfwcL-) · [news.md](https://drive.google.com/file/d/1-Dmnz9WWvVTl2O3ZXlOCx2pM_0RdGmXa/view) · [Mobile FE11](https://drive.google.com/file/d/1JkAS5N8ttpAKg8uw5-I1KbZh9Uydw2MX/view) · [PM11 Mobile](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/54bf8afa70e4680884025bd7ee7fb25a3d31d63b/docs/handoff/2026-12-17-pm11/MOBILE). Link Drive kế thừa, chưa xác minh thay đổi online trong lượt tổng hợp.
- D:/Do_AN_Drone/New_15_12/ROADGUARD-WEB-MOBILE-DOT-06-IMPLEMENT — 01-QUYET-DINH-VA-API.md, MOBILE/API-INDEX.md, MOBILE/openapi.yaml, WEB/API-INDEX.md, WEB/openapi.yaml, WEB/openapi.lan2-overrides.yaml, ui-flow, kịch bản và overrides liên quan. D:/Do_AN_Drone/New_15_12/HUONG-DAN-TEAM-TEST.md, RoadGuard-Bo-Test và FE-Test-Images có sẵn trong cùng thư mục New_15_12.
- D:/Do_AN_Drone/New_17_12/news.md và hai thư mục Mobile, Web. Đọc Mobile/20261217-0310-RoadGuard-Mobile-PM12-b3efaa3b.md và Mobile/20261217-0705-RoadGuard-Mobile-B6.1-5c75615b.md. Bản tin cục bộ 17/12 không chứng minh server còn hoạt động hôm nay.
- D:/Do_AN_Drone/17_10, D:/Do_AN_Drone/14_10-Backend_thongtin-Official và D:/Downloads/Full-Knowle-FE-BE-AI để truy vết. Ưu tiên quyết định Owner hiện hành, governance, hợp đồng R4 và BE đúng SHA.
- Từ gốc Mobile đọc AGENTS.md, docs/specs/00_Governance/01_Authority-and-Source-of-Truth.md, docs/specs/01_Product-and-Roles/02_Actor-Client-Permission-Matrix.md, docs/specs/02_Business-Workflows/, docs/specs/06_Mobile-Expo/, skills/roadguard/SKILL.md và skills/code-review/SKILL.md theo phạm vi. Hồ sơ trước kỳ ở docs/worklogs/ROADGUARD-MOBILE-HANDOFF-20261218.md, có phần trùng ngày 18, không cộng dồn số commit.
- UI dùng docs/design/crew-390/reference/README.md, skills/DESIGN.md mục 1A–1C, .agents/rules/mobile-ui.md, .agents/skills/roadguard-mobile-ui/SKILL.md, .agents/skills/ui-ux-pro-max/SKILL.md và src/design-tokens.ts. Giữ giao diện anh-new đã duyệt và logic R4. Chỉ thêm Product Design Audit khi cần đánh giá thị giác, Expo khi có vấn đề native. Không yêu cầu agent chạy cả bộ plugin.

## 3. Các đầu mối Codex

Dùng read_thread với hostId local trước khi dựa vào từng chat. Nội dung chat là bằng chứng cần kiểm lại, không tự cấp quyền. Nếu đổi tên, dùng ID trong link.

- [pm1](thread://01a282f9-f6b6-75d2-bc27-ad0f3aa9f7b5?hostId=local) — PM13, lịch sử Operator và phân biệt thời hạn nộp với kiểm tra GPS.
- [Audit Operator PM13 closeout](thread://01a28515-6a52-7161-99ed-2c5123ad7633?hostId=local) — tham chiếu cũ, lần đọc này không trả lượt hội thoại. Không suy diễn kết quả từ tên.
- [culi làm việc](thread://01a28518-f1b3-7f43-bb38-ad215b13ebb8?hostId=local) — Mobile. Giao sửa theo file, luồng và tiêu chí cụ thể. Đọc diff sau khi báo xong.
- [culi tạo nv](thread://01a2850a-6357-75c2-ac96-cd36ccd8677a?hostId=local) — kiểm fixture và biên nhận, thao tác PM/Supervisor qua Web/API đúng quyền khi được giao. Không polling liên tục để chờ anh test.

Mỗi lần giao ghi rõ mode, mục tiêu, tình huống tái hiện, đường dẫn và SHA tham chiếu, API, allowlist, phần cấm thay đổi, kiểm thử tối thiểu và cách báo kết quả. Đợi việc đang làm kết thúc trước khi thêm việc chồng file. Không coi prompt soạn sẵn là đã gửi. Không sao chép mật khẩu, token hay URL ký vào log, file hoặc báo cáo.

## 4. Crew và dữ liệu Kênh Đông

### Diễn biến kiểm thử

- Samsung từng quên bật fake GPS. Anh bật lại và tạo phản ánh Reporter tại vị trí mong muốn. Mốc cũ 00:34–00:44 ngày 18/12 với GPS 10.949056, 106.492300 thuộc Tuyến Note20, cách tuyến tên Kênh Đông 24,46 km. Không dùng tọa độ cũ để giao nhiệm vụ mới. Đọc lại GPS của ảnh CAPTURE đầu tiên, project, tuyến, assignment và vị trí thiết bị. Wire GeoJSON theo [lon, lat].
- F3GGL là SURVEY. Nhãn Đã nhận ở lần kiểm lúc 15:28 chỉ cho biết đã tiếp nhận. Phải đọc M02/M08 để xác nhận nộp và giải phóng tuyến. XWDCM là FIELD xác minh phản ánh, có thể bắt đầu từ Reporter gửi lỗi rồi Web xử lý phân công. Không suy ra đã giao Crew chỉ vì Reporter gửi thành công.
- **9L6KE** hoàn thành lúc 19:36:05 ngày 18/12 theo QA. M08 HTTP 200 vòng 1 có một ACCEPTED, không có RETRY hoặc REJECTED. Tuyến được mở lại. Anh chủ động chuyển MEASURE sang FAST_TRACK, policy v1 cho phép khi SAFE, đủ 3 ảnh trước và 3 ảnh sau. Kết quả CPUKW khi kiểm còn PENDING_PM. Đây chưa phải PM duyệt hay dự án hoàn tất.
- MEASURE_ONLY và NORMAL chưa có bằng chứng hoàn tất trong lượt trên. Kiểm W19, W22/W23, tuyến và quyền mới nhất. W24 tại lần kiểm chưa có phương án NORMAL trình duyệt. Theo W24–W28 cần PM lập/trình, Supervisor duyệt và PM giao khi APPROVED. Không bịa quyết định từ chối để mở luồng. NORMAL theo M10, W30/W31. Đợt chỉ Fast Track theo W25/W26 rồi Supervisor xác nhận W31.

### Lỗi, thay đổi và cách kiểm lại

| Hiện tượng | Đã xử lý hoặc đang sửa | Nghiệm thu tiếp |
|---|---|---|
| Bấm nhận chậm, chuẩn bị ngoại tuyến lỗi dù có mạng | M05/M06 bắt buộc trước M03 online. Đã sửa kiểm tệp Expo, checksum, tái dùng kiểm dung lượng, mở gói sớm và quyền theo M02. Còn diff bundle store và hook. | Đo tách M02, M05, M06, kiểm ổ đĩa, M03, cập nhật UI. Không quy lỗi cho agent đang chạy. Khi M03 chưa rõ, đối soát M02 trước replay. |
| Chụp lỗi và quyền đổi giữa chừng | Đã sửa xác nhận nguồn FIELD. WIP ViewFinder thêm zoom và đổi camera trước/sau theo ý anh, không phải xoay màn hình. | Thử camera thật, đổi camera, nền/khôi phục, quyền bị thu hồi, online và mất mạng. Kiểm lại ba nút theo từng màn, không khẳng định đã đạt mọi luồng. |
| Đã hoàn thành nhưng không thấy trong bộ lọc | 3448d25 bổ sung lịch sử local đã xác minh. | Kiểm sau reload, đổi tài khoản, lọc, phân trang và tránh trùng. Tách đã nhận, đã nộp, PM duyệt. |
| UI tự chế, chữ kỹ thuật, ảnh dọc bị ép | SURVEY đã khôi phục sau bản thu gọn. FIELD và workspace khác được chỉnh tiếp. Đồng bộ còn diff, giữ nghiệp vụ R4 và bỏ thuật ngữ nội bộ. | So từng màn, từng trạng thái với anh-new. Đừng dùng một màn đại diện cho tất cả. |
| Gửi ảnh theo lô chậm, mở ảnh lâu | Có commit giảm chi phí và chỉnh thumbnail. WIP cho gửi từng ảnh tùy chọn, tiến độ từng tấm, gửi chung tái dùng biên nhận, lưới ba cột theo vòng/giai đoạn và xem trước lúc tải ảnh lớn. | Note20 từng thấy lưới 9L6KE, vẫn có chờ. Đo lần mở đầu, mở lại, đổi ảnh nhanh, ảnh local/remote, lỗi và retry. Kiểm SURVEY riêng, không giả định dùng cùng panel. |

Giữ Capture V3, MediaVault và nguồn ký. Mỗi bộ 3–5 tệp, xác nhận khóa BEFORE trước AFTER. Tải từng ảnh không thay cho nộp kết quả. Kiểm M31/M30 và biên nhận trước khi tái dùng. M07 chưa rõ thì M08 đúng assignment, round, batch. Giữ clientResultId cho RETRY hợp lệ và tách M09/M10. Không xóa journal hoặc ảnh để xử lý lỗi.

## 5. Operator B6, B6.1 và PM13

**PQQD7** dài 9 km, ba chặng, dải CENTER. Project 18ab48eb-2eba-469c-932f-1023e181ab83. Chặng đầu 0–3000 m. Không trộn với chuyến 1,2 km LEFT/RIGHT.

Khoảng 00:59–01:01 ngày 19/12, Final14-12demo.mp4 khoảng 44,4 MB. M25 khoảng 850 ms, M26 khoảng 2767 ms. PUT đầu bắt đầu sau 3,889 giây, máy chủ xác nhận phần đầu sau 17,298 giây tính từ đầu, riêng PUT đầu khoảng 13,385 giây, các phần tiếp theo khoảng 13–20 giây. Đây là một lần đo. M18 HTTP 202. M19 HTTP 200 lần đầu như sau.

```json
{"missionId":"4a41c285-1bd8-410a-8ecb-5de0962b38e3","legs":[{"legId":"1d651aec-59cd-540f-b9d7-6c1d3725263f","clipId":"1f20d61f-4c47-46ec-9335-18680a61f178","state":"VALIDATING","reason":null}],"missingIntervals":[{"stripId":"CENTER","fromM":0,"toM":9000}],"complete":false}
```

### Quyết định của nhóm trưởng và cách kiểm

- M15 danh sách, M16 chi tiết cấp projectId, missionId, legId và uploadTargetId. M17 phản hồi nhiệm vụ. M25–M29 gửi MP4 gốc. M18 gắn clip. GET /api/v1/projects/{projectId}/drone-missions/{missionId}/coverage là M19. Không suy missionId từ task, target hoặc clip. Thời điểm nộp độc lập kết quả GPS/AI.
- Khi VALIDATING hiện “Đang kiểm tra GPS và độ phủ”. Khoảng thiếu còn tạm thời. Không kết luận cần bổ sung, không yêu cầu chọn lại. PASSED theo đúng legId là chặng đạt GPS. Toàn chuyến chỉ đạt khi complete === true và missingIntervals là mảng rỗng.
- GPS_GAP, SUPPLEMENT_REQUIRED, FAILED hiển thị theo state và reason thực. SYSTEM_ERROR báo hệ thống chưa kiểm tra được, SYSTEM_RETRY báo đang thử lại. Không gán khoảng thiếu toàn chuyến cho clip, không đổi CENTER thành trái/phải. M16 quyết định có được thay clip hoặc bay bù. REPLACE_VIDEO giữ replacesClipId, bay bù cần chặng con BE cấp.
- caa5f18 sửa cập nhật M19 trực tiếp, phản hồi khi bấm và tự kiểm sau M18, mỗi 5 giây tối đa 12 lượt khi còn chờ. Hủy đúng phiên/chuyến và cho cập nhật tay sau timeout. Không gửi lại M18 để xem kết quả. Ảnh sau đó có báo cần bổ sung nhưng thiếu body cuối. Đọc lại M19 với state, reason, missingIntervals, complete và M16 mới trước khi kết luận.
- a34d0be giảm sao chép MP4 và đo thời gian PUT. WIP hiển thị sendingParts trước ACK, chỉ tăng tiến độ xác nhận khi có ACK. Phân biệt lỗi gửi với lỗi kiểm tra. Cần đo lại với cùng file và mạng, không hứa tăng băng thông.
- Xem clip còn chờ khi tua ngược. WIP gom thao tác tua khoảng 120 ms và bỏ suy luận sai từ bufferedPosition. BE có Range cho preview được bảo vệ. Kiểm HTTP 206, Content-Range và If-Match đúng tài nguyên. Chưa chứng minh cache đĩa hoặc tua tức thì. Đọc RoadGuardSystem.API/Controllers/UploadsController.VideoPreview.cs và DroneMissionsController.cs tại SHA BE.
- **Ngoại lệ UI được anh yêu cầu** trong app/(drone)/requests.tsx. Bản anh-new dùng cam cho cả hai. WIP cho Chờ tiếp nhận màu cam có đồng hồ và Đã nhận viền xanh có dấu kiểm. Giữ quá hạn đỏ, ACCEPTED đã có firstSubmittedAt là Đã nộp clip. Chưa commit. Đã có báo cáo ảnh trước/sau trên Samsung, typecheck và 36/36 test UI. Không đổi lại chỉ vì khác mẫu.

## 6. Reporter, Web và rủi ro tồn

- Reporter M11–M14, M20–M24. Đã xử lý tìm kiếm theo phiên, phân biệt trạng thái trống, mã PM13, quyền theo report, khôi phục ảnh và đối soát bổ sung. Mỗi lỗi một Report. Dùng publicStatus của đúng Report, thiếu thì Chưa xác định. W09 từ M13, M14 giữ reportId và If-Match M12. Ảnh hoàn công theo afterPhotoIds qua DownloadReporterEvidence.
- Web tại goatH đọc src/api/services/crewTaskService.ts, pm12FlightService.ts và repairSafetyService.ts. Đối chiếu W23 và yêu cầu bổ sung chặng. PM và Supervisor chỉ thuộc Web. Mobile chỉ có REPAIR_CREW, DRONE_OPERATOR, REPORTER. Không đưa kinh phí, định mức hoặc giá vào app.
- Tồn từ báo cáo 18/12 cần kiểm lại trước khi đóng. Ca 46HZQ về quyền và khởi động lại. M30 khi admission đã gắn FileId nhưng upload hết hạn cần xác minh đường phục hồi, giữ lệnh và file. Safety cần đúng project/package/item và evidenceLinkId theo binding MEASUREMENT. Chưa có bằng chứng M02/M05/M08 đủ nối item. Đọc RepairSafetyController.cs và hợp đồng hiện hành, không dùng defectId thay itemId.
- Journal trước POST, giữ nguyên actor, phiên, môi trường, body và Idempotency-Key. Timeout giữ UNKNOWN_OUTCOME. Kiểm quyền sau await và restart. Không dùng mock để lấp thiếu hợp đồng.

## 7. Nghiệm thu và thứ tự tiếp quản

1. Đọc diff và log mới, xác định ai còn sửa file. Kiểm lại M19 của PQQD7 nếu được phép đọc live và còn phiên. Chụp kết quả đã lọc bí mật. Đo thời gian nhấn gửi, PUT, ACK và tua trên Samsung. Không tự nộp lại clip.
2. Kiểm Crew trên thiết bị. Chọn fixture hợp lệ, xác minh MEASURE_ONLY và NORMAL riêng. Đo nhận nhiệm vụ, lỗi ngoại tuyến, ảnh từng tấm, gửi lô, retry và lịch sử. Không tự tạo nếu anh chỉ yêu cầu rà soát.
3. Đối chiếu UI các luồng còn lại với SHA anh-new, báo khác biệt và xin duyệt nếu thay bố cục lớn. Giữ ngoại lệ Owner đã chốt.
4. Kết quả lịch sử từng phần gồm B6 91/91, báo cáo Mobile mới nhất 60/60, UI danh sách 36/36. Các bộ có thể trùng, không cộng số. Báo cáo 60/60 có typecheck, diff và quét bí mật đạt, không chạy Android, HTTP live, APK hay full regression ở lượt đó. Có báo cáo bộ cũ lỗi 32/32 do tham chiếu file đã bỏ, CP05 cũng từng lỗi CrewOfflineFieldTask.tsx. Phân loại lại trước khi chốt. Không coi toàn bộ hồi quy xanh.
5. Khi được giao triển khai, kiểm C và D trước test/build. Tái dùng Metro và dev build Samsung Note20 SM-N980F, package com.hoanghai.roadguard.dev. Kiểm adb devices, adb reverse --list và Metro trước khi cần adb reverse tcp:8081 tcp:8081. Expo http://127.0.0.1:8081. API từng dùng https://roadguardsystem.tail79aea8.ts.net/api/v1, xác minh lại host trước test. Không in toàn bộ .env.local. Đọc START-ROADGUARD-SAMSUNG.ps1 trước khi chạy. Không xóa dữ liệu app, tạo APK, ZIP, log hoặc ảnh trùng.
6. Tách kết quả logic, HTTP, Android, ảnh trước/sau và full regression. Chỉ commit theo đơn vị đã đạt gate, stage đúng file. Không tự sửa BE, push, merge, reset, stash, clean, rebase, đổi nhánh, tạo worktree hay xóa dữ liệu. Lượt soạn tài liệu này chỉ kiểm tài liệu và Git, không chạy lại runtime.

## 8. Lệnh PowerShell đọc máy và Git

Chạy qua terminal hoặc exec_command. Đọc output thật. Nếu SHA remote mới chưa có ở máy, ghi nhận chênh lệch và lấy ref đúng quy trình trước khi dùng. Không checkout đè WIP.

```powershell
Set-Location -LiteralPath 'D:/Do_AN_Drone/FE_AppMobile'
Get-Content -Encoding utf8 AGENTS.md
foreach ($repo in @('.', '../FE_Web', '../RoadGuardSystem-develop')) {
  git -C $repo status --short --branch
  git -C $repo rev-parse HEAD
  git -C $repo remote get-url origin
  git -C $repo ls-remote --heads origin main develop anh-new integration/r4 goatH tung
}
git log -15 --oneline
git rev-list --left-right --count origin/main...HEAD
git diff --stat
git diff --cached --stat
git diff -- 'app/(drone)/requests.tsx' 'app/(drone)/request-detail.tsx' 'app/(drone)/upload.tsx'
git show '2b31f5ee:app/(drone)/requests.tsx'
git -C ../RoadGuardSystem-develop show '54bf8afa:RoadGuardSystem.API/Controllers/DroneMissionsController.cs'
git -C ../RoadGuardSystem-develop show '54bf8afa:RoadGuardSystem.API/Controllers/UploadsController.VideoPreview.cs'
git -C ../FE_Web show '0e792331:src/api/services/crewTaskService.ts'
rg -n 'VALIDATING|missingIntervals|sendingParts|bufferedPosition' app src
```

## 9. Toàn bộ thay đổi Mobile chưa commit trước khi viết file này

M là tracked đã sửa, ?? là chưa theo dõi. Không tự dọn bất kỳ mục nào.

```text
 M app/(crew)/sync.tsx
 M app/(drone)/request-detail.tsx
 M app/(drone)/requests.tsx
 M app/(drone)/upload.tsx
 M src/api/crewR4EvidenceUpload.ts
 M src/api/crewR4WorkDraft.ts
 M src/api/crewTaskR4BundleStore.ts
 M src/api/droneB6LegUpload.ts
 M src/components/ViewFinder.tsx
 M src/components/crew/CrewR4TaskWorkflowPanel.tsx
 M src/components/drone/DroneB6ClipPreview.tsx
 M src/hooks/useCrewR4TaskFlow.ts
 M tests/crew-camera-lifecycle.test.cjs
 M tests/crew-r4-bundle-p104.test.cjs
 M tests/crew-r4-capture-lock.test.cjs
 M tests/crew-r4-evidence-upload.test.cjs
 M tests/crew-r4-ui.test.cjs
 M tests/crew-sync-empty-legacy.test.cjs
 M tests/drone-b6-mobile-r4.test.cjs
 M tests/drone-b6-ui.test.cjs
?? START-ROADGUARD-SAMSUNG.ps1
?? docs/worklogs/CREW-CONTRACT-SCOPE-AUDIT-20261213.md
?? docs/worklogs/CREW-TASK-OPEN-PERFORMANCE-AUDIT-20261213.md
?? docs/worklogs/GROUP1-OFFLINE-HANDOFF-20261125.md
?? docs/worklogs/MOBILE-UI-PARITY-CP01-20261217.md
?? docs/worklogs/OFFLINE-HANDOFF-FULL-20261125.md
?? docs/worklogs/OPERATOR-CONTRACT-SCOPE-AUDIT-20261212.md
?? docs/worklogs/OPERATOR-UPLOAD-NETWORK-BENCHMARK-20261213.md
?? docs/worklogs/REPORTER-CONTRACT-SCOPE-AUDIT-20261213.md
?? docs/worklogs/ROADGUARD-MOBILE-HANDOFF-20261218.md
```

## 10. Nhật ký đủ 36 commit Mobile trong kỳ

Trích git log theo thời gian từ cũ đến mới, múi giờ +0700. Dùng git show với mã đầu dòng sau thời gian để đọc diff.

```text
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
2026-12-18 09:19:04 +0700 e6e3ba5 fix(mobile): align crew and operator PM13 labels
2026-12-18 10:32:31 +0700 3b0ff8f fix(mobile): validate PM13 codes across R4 screens
2026-12-18 10:32:44 +0700 f1e13b2 fix(reporter): clarify verified photo recovery and cover current capture
2026-12-18 10:32:50 +0700 0a8863c test(crew): exercise the current M01 and M02 screens
2026-12-18 14:30:31 +0700 2ad411f fix(operator): guide recovery after M18 clip rejection
2026-12-18 15:28:54 +0700 0447a4f fix(crew): compact the R4 survey workspace
2026-12-18 15:41:28 +0700 dc0f5e7 fix(crew): restore the anh-new R4 survey workspace
2026-12-18 15:58:45 +0700 e1dda76 fix(crew): verify R4 offline evidence through Expo
2026-12-18 16:09:22 +0700 cf15e31 fix(crew): reuse the offline bundle disk check within preparation
2026-12-18 16:18:27 +0700 a34d0be perf(operator): reduce B6 MP4 file copies and measure first PUT
2026-12-18 16:43:18 +0700 bacb0d4 fix(crew): confirm saved field capture source after session change
2026-12-18 17:16:29 +0700 d3e5a85 fix(crew): align R4 task workspaces with approved layouts
2026-12-18 17:32:40 +0700 b7aea57 fix(crew): fit R4 evidence thumbnails to the photo grid
2026-12-18 17:55:14 +0700 f603e44 perf(crew): reduce photo preview and transfer overhead
2026-12-18 18:04:33 +0700 3448d25 fix(crew): show verified completed tasks from local history
2026-12-19 02:06:06 +0700 caa5f18 fix(drone): harden M19 coverage refresh
```
