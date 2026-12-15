# RoadGuard · Đối chiếu ý kiến hội đồng HD14622 với RC4.1

**FA26SE219 · 14/12/2026 · Bản rà soát để nhóm chuẩn bị bảo vệ lần 1**

[Biên bản ngày 11/12](https://docs.google.com/document/d/1T2rvAoszjkI2a-aJ4lSz6oD-3wRb7bgi/edit) ghi kết luận **Đạt, bảo vệ lần 1**. Phạm vi dưới đây gồm bốn câu hỏi, lỗi demo ảnh đen và yêu cầu nộp tài liệu. Đây là bản tự rà kỹ thuật, chưa phải xác nhận nghiệm thu của hội đồng.

## 1. Câu trả lời cho từng góp ý

| Ý kiến | Kết luận | Nhóm có thể trình bày và cần chứng minh thêm |
|---|---|---|
| Thầy Sang 1 · Vì sao người dân cần đăng nhập? | Có căn cứ giữ đăng nhập | Reporter theo dõi hồ sơ riêng, bổ sung ảnh đúng yêu cầu và nhận tiến độ theo từng lỗi. API tạo yêu cầu đúng vai trò. Demo bằng hai tài khoản, chứng minh B không xem hoặc bổ sung hồ sơ của A. Biên bản đặt câu hỏi về sự cần thiết, không yêu cầu bỏ đăng nhập. |
| Thầy Sang 2 · Hệ thống có tự gợi ý trùng để PM chọn nhanh? | Đã có chức năng cốt lõi | PM mở **Liên kết phản ánh trùng lặp**, chọn nguồn. Web tự gọi API, cho so ảnh, tích hoặc bỏ từng dòng, ghi lý do và xác nhận. Tìm theo vị trí trong dự án, mặc định 100 m, ưu tiên khoảng cách rồi chênh thời gian. Chưa có căn cứ nói hệ thống so khớp ngữ nghĩa, phân loại lỗi bằng ảnh hoặc tự quét nền. Chưa chạy giao diện thật. |
| Thầy Sang 3 · PM xem vòng đời từ khởi tạo tới kết thúc ở đâu? | Một phần | **Tổng quan dự án** có bốn giai đoạn. **Nhật ký hoạt động** tại `/pm/audit-trail` đọc sự kiện theo dự án. API trả `PARTIAL`, thiếu lịch sử Case/candidate và các bước AI thật chưa kết thúc. Chưa chứng minh một timeline có đủ ngày tạo, bàn giao, xác nhận tuyến, khảo sát, các đợt sửa, nghiệm thu và đóng dự án. |
| Thầy Tài 1 · Nhiều phản ánh gần nhau có xử lý chung một việc được không? | Có thiết kế và từng phần BE, chưa đạt xuyên suốt | Một Case có nhiều báo cáo. FIELD nhận nhiều điểm cần xác minh, MEASURE nhận nhiều mã lỗi đã xác nhận. Cùng hư hỏng thì giữ một mã lỗi. Hư hỏng khác nhau cùng tuyến được đi chung chuyến, giữ từng mã và tiến độ. Cần chứng minh đường đi sau khi gộp, từ điểm đến Crew, quyết định PM, gói NORMAL và công bố đúng từng người. |
| Demo · Máy ảo gửi ảnh đen | Chưa có bằng chứng khắc phục | Mobile chờ camera sẵn sàng, bắt lỗi khi chụp, có kiểm tệp rỗng. Ảnh JPEG toàn đen vẫn có thể có dung lượng hợp lệ. Chưa thấy kiểm nội dung tối đen trên đường chụp đã rà. Kiểm bằng thiết bị thật và máy ảo, đối chiếu ảnh trước gửi với ảnh Supervisor mở lại. |
| Chủ tịch · Tài liệu chưa nộp tại buổi review | Chưa xác minh việc nộp sau đó | Đối chiếu bộ RP đã nộp, mã phiên bản, thời gian và quyền xem của hội đồng. Handoff kỹ thuật và tài liệu lưu máy chưa chứng minh đã nộp. Biên bản không nêu lỗi demo nào khác đủ chi tiết để kết luận. |

## 2. Điểm phải kiểm trước khi giao team

### P0 · Sau điều phối, liên kết hoặc tách có thể làm mất điểm khỏi màn hình PM

1. W08 ghi `ReporterVerificationPoint` theo Case, Report, phiên bản đoạn và ảnh đã chọn. Từng báo cáo được điều phối độc lập có Case ban đầu khác nhau.
2. Trong nhánh `link` và `split` đã đọc, BE kết thúc liên kết cũ và tạo liên kết Case–Report mới. Chưa thấy xử lý tương ứng cho điểm và nguồn hiện trường trong hai nhánh này.
3. W37 và FIELD đọc theo cặp Case–Report đang hoạt động. W10 lấy điểm theo Case hiện tại. Nếu R18 chuyển từ K18 sang K17 mà điểm vẫn thuộc K18, R18 có thể không xuất hiện trong hàng chờ, thiếu điểm khi kết luận hoặc trả `invalid_scope` khi giao.
4. Ca test nhóm hiện dùng `JoinUnassigned` trước W08. Cần thêm đúng thứ tự PM dùng thật **điều phối riêng → gợi ý → liên kết → đọc W37/W10 → giao FIELD → tách và đọc lại**. Đây là rủi ro từ đọc code, chưa tái hiện bằng test đỏ riêng.

**Đề xuất.** Trước khi chuyển, kiểm cùng tuyến và phiên bản hình học. Với điểm chưa có việc, cập nhật liên hệ hiện hành và lịch sử trong cùng giao dịch, giữ ID điểm. Khi có công việc mở hoặc kết quả đã công bố, chặn chuyển không an toàn với lý do rõ ràng. Kiểm cả hai chiều và replay. Tránh thay đổi hồ sơ đã nghiệm thu.

### P0 · Kiểm chuỗi kết luận và kho lỗi

- Bản cập nhật đã tách nhánh kết luận FIELD với `B4Verification.ReadAsync` và `StoreFieldConclusionAsync`. W08 có thể để trống phương thức. Cần kiểm kết luận thật sau khi chuyển báo cáo giữa hai Case, ảnh của nhiều điểm, quyền công bố và tiến độ từng Reporter. Phân biệt bằng chứng Crew với ảnh Reporter.
- B4 đã có mã đọc kho, tạo, gắn, tách nguồn và tính mật độ. Thao tác W15 gắn nguồn vào mã lỗi khác với việc chuyển báo cáo giữa Case. Kiểm với schema thực tế, dữ liệu có sẵn và DB trống. Fixture tạo riêng bảng xác minh. Kiểm migration trước khi triển khai để W08 không trả `503 service_unavailable`. Chưa chạy migration trên dữ liệu dùng chung.
- RC4.1 nền có W10 một báo cáo và W15 giới hạn thao tác. Dùng bổ sung B3–B4 cho mẫu `reports[].points[]` và `CREATE/LINK/SPLIT`. Giữ các API đang dùng về gợi ý, liên kết và timeline trong danh sách tích hợp của FE. Chúng không xuất hiện trong hai YAML Web thay đổi đã rà. Xác nhận hợp đồng thực tế trước khi sinh client.
- W08 đang chọn một ảnh mốc mỗi báo cáo trong lần điều phối. Cần chứng minh đường tạo điểm thứ hai khi R17 thực sự có hai vị trí. Không suy số điểm từ số ảnh. Đừng đồng nhất số báo cáo, điểm xác minh, mã lỗi và nhiệm vụ.

**Gói NORMAL.** `RoadGuardSystem.DTOs/Repairs/RepairWorkflowDtos.cs` dòng 13 vẫn khai báo `RepairPackageCreateInput(Guid DefectId, ...)`. Controller cũ duyệt và giao theo `itemId`. Trong [API-INDEX B3–B4](file:///C:/Users/HoangAnhVu/Downloads/RoadGuard-B3-B4-20261214/WEB/API-INDEX.md) dòng 74–86, W24–W31 quy định trình và giao nguyên gói. Chưa thấy đường ghi `repair-packages/submissions` và `{packageId}/dispatch` tương ứng ở controller đã rà. Không dùng ca W15 đạt để kết luận W28 đã hoạt động.

### P1 · Những phần hội đồng nhìn thấy

- Web hiển thị gợi ý ngay khi PM mở phản ánh đủ GPS, đánh dấu khác tuyến hoặc đã kết luận, không cho chọn mục không hợp lệ. Giữ PM xác nhận bằng ảnh. **100 m** dùng tìm ứng viên, **60 m** dùng đánh giá tim tuyến với điều kiện trong hai đầu. Một cặp đường song song là ca kiểm bắt buộc.
- Từ mỗi giai đoạn ở Tổng quan, mở đúng Nhật ký đã lọc dự án. Ghi thời điểm, người thực hiện, kết quả và đường dẫn chứng cứ. Nếu thiếu nguồn thì giữ cảnh báo. Không tự dựng ngày bằng ngày cập nhật cuối.
- Mobile cho xem trước, chụp lại và cảnh báo khung hình gần đen. Thử một ảnh bình thường, một ảnh đen hợp lệ và một ảnh thiếu sáng có chi tiết. Đối chiếu tệp gốc và tệp tải lại để tách lỗi camera khỏi lỗi truyền hoặc hiển thị. Chuẩn bị điện thoại thật cho buổi demo.

## 3. Ca nghiệm thu đề xuất

| Bước | Kết quả mong đợi |
|---|---|
| Hai người gửi R17 và R18. R17 có P1 và P2. R18 có P3 trùng P1. | Hai mã báo cáo riêng, ba điểm. Người gửi chỉ xem báo cáo của mình. |
| Supervisor điều phối riêng. PM mở R17, so ảnh R18, bỏ chọn, chọn lại rồi xác nhận. | Không thay dữ liệu khi mới xem. Sau xác nhận, một Case có đủ hai báo cáo và ba điểm. Gửi lại không tăng số điểm. |
| Giao một chuyến FIELD trên cùng tuyến, đồng bộ kết quả, PM xác minh. | P1 và P3 cùng D1. P2 là D2. Hai lỗi thực tế, hai điểm trên bản đồ mật độ nếu khác vị trí. Một lỗi có nhiều ảnh vẫn đếm một lần. |
| Trình gói NORMAL cho D1 và D2, một Crew thực hiện, chấm và nghiệm thu theo quy trình. | Một gói, hai dòng. Không đóng gói chỉ vì đã đồng bộ một dòng. Kiểm người duyệt và khóa tuyến đến khi Supervisor xác nhận. |
| Kiểm tiến độ công bố độc lập với ca gói trên, dùng dữ liệu D1 đã hoàn tất và D2 còn mở. | R17 hiện 1/2, R18 hiện 1/1. Khi D2 hoàn tất R17 thành 2/2. Không gửi thông báo lặp và không lộ thông tin giữa người báo. |
| Thử hai điểm gần nhau ở hai tuyến song song, tách nguồn gắn sai, sau đó mở lại timeline. | Không giao nhầm tuyến. Giữ nguồn sau khi tách. PM xem được lịch sử có thời gian và người thực hiện. |

## 4. Dấu vết đối soát

- Nhánh `anh`, HEAD `add85b313d848290a9b0d303c2be9b5a896c06c4`. Mốc `origin/develop` cục bộ `355e70da`. Có thay đổi chưa commit và tệp mới trong API, BusinessObjects, DTOs, Repositories, Services, tests, planning và docs. Mã đang được cập nhật trong lúc rà. HEAD một mình không tái tạo được lần kiểm này.
- [RC4.1 nền](file:///C:/Users/HoangAnhVu/Downloads/RoadGuard-Handoff-RC4.1-20261214/01-BE-SPEC.md) · [Bổ sung Web B3–B4](file:///C:/Users/HoangAnhVu/Downloads/RoadGuard-B3-B4-20261214/WEB/WEB.md) · [OpenAPI mới hơn](file:///C:/Users/HoangAnhVu/Downloads/RoadGuard-B3-B4-20261214/WEB/openapi.yaml) · [Kế hoạch B4](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/docs/superpowers/plans/2026-12-14-rc4-b4.md).
- Đọc mã Web tại `39f8ec8` và Mobile tại `1d85bf3` trên máy. Chưa kiểm bản FE đang triển khai, camera thật, dịch vụ ngoài hoặc dữ liệu dùng chung.

| Nội dung | Vị trí kiểm tra |
|---|---|
| Reporter | [ReportsController](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.API/Controllers/ReportsController.cs) dòng 24–97 và 136–150 · [ReporterReportService](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Services/Implementations/Reports/ReporterReportService.cs) dòng 18 |
| Đề xuất và liên kết | [ReportPossibleMatchesRepository](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Reports/ReportPossibleMatchesRepository.cs) dòng 57–96 · [ReportPossibleMatchesOptions](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Services/Options/ReportPossibleMatchesOptions.cs) · [Hộp thoại Web](file:///D:/Project%20FE/FE_Drone_Web/src/pages/(pm)/ai-review/LinkReportsModal.tsx) dòng 89–125 · [Chọn từng mục](file:///D:/Project%20FE/FE_Drone_Web/src/pages/(pm)/ai-review/PossibleReportMatches.tsx) dòng 55–71 và 135–156 |
| Vòng đời | [ReportingService](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Services/Implementations/Reporting/ReportingService.cs) dòng 85–111 · [Các giai đoạn](file:///D:/Project%20FE/FE_Drone_Web/src/pages/(pm)/project-overview/ProjectTimelineStepper.tsx) · [Nhật ký](file:///D:/Project%20FE/FE_Drone_Web/src/pages/(sup)/audit-trail/ProjectAuditTrail.tsx) dòng 136–180 |
| Điểm theo Case | [W08](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Cases/RoutingMapRepository.Reporter.cs) dòng 110–139 · [Link và split](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Cases/CaseWorkflowRepository.cs) nhánh `link` và `split` · [W37 và W10](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Cases/RoutingMapRepository.Verification.cs) · [Đọc điểm FIELD](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.ReporterPoints.cs) dòng 17–27 |
| Giao việc và kho lỗi | [Các loại việc](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Inspections/FieldInspectionWorkflowRepository.CrewOffers.cs) dòng 16–27 · [Quyết định theo nguồn](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.Repositories/Implementations/Defects/DefectWorkflowRepository.Sources.cs) · [Lệnh sửa](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/RoadGuardSystem.API/Controllers/RepairPackagesController.cs) dòng 37–53 |
| Camera | [ViewFinder](file:///D:/Project%20FE/FE_Drone_mb/FE_Drone_Mobile/src/components/ViewFinder.tsx) dòng 182–205 · [Tải ảnh](file:///D:/Project%20FE/FE_Drone_mb/FE_Drone_Mobile/src/store/uploads.ts) dòng 445 |
| Kiểm thử | [Đề xuất trùng](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.ApiTests/Cases/CaseReportDetailsHttpTests.cs) · [Timeline](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.ApiTests/Repairs/FormalScopeAndTimelineHttpTests.cs) · [Điều phối](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.ApiTests/Cases/ReporterRoutingMapHttpTests.cs) · [Nguồn lỗi](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.ApiTests/Defects/B4SourceDecisionHttpTests.cs) · [Quy tắc K17](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.UnitTests/Cases/CaseVerificationTests.cs) |

## 5. Kiểm thử cục bộ

- Chạy `dotnet test` cho nhóm `CaseVerificationTests` sau build. **37/37 đạt**. Bao gồm hai báo cáo cùng lỗi, kết luận có điểm âm và dương, bằng chứng bị tái sử dụng, thiếu điểm và thay đổi phiên.
- HTTP với SQL Server Testcontainers, bộ `RoadGuardSystem.ApiTests.dll` lúc 14:30:34, chạy `dotnet test --no-build` sau khi lần build chung vướng một tiến trình kiểm thử khác. **20/21 ca đạt**. Kiểm tạo phản ánh, quyền riêng tư, gợi ý 100 m và liên kết, nhật ký dự án trả PARTIAL, bảy tình huống GPS, W36, W37, W10, W09, W11, kiểm quyền đọc ảnh, gắn và tách nguồn, mật độ cùng tranh chấp hai PM. Gói kiểm thử dùng dữ liệu cô lập. Có ca dùng mô phỏng lưu ảnh và tạo trực tiếp dữ liệu nguồn. Chưa kiểm camera, MinIO thực hoặc toàn hệ thống.
- Ca `WrongRouteOrProjectAndRepairInProgressCannotMoveTheSelectedSource` dừng ở [dòng 196](file:///C:/Users/HoangAnhVu/.codex/worktrees/roadguard-be-analysis-1213/RoadGuardSystem/tests/RoadGuardSystem.ApiTests/Defects/B4SourceDecisionHttpTests.cs). Kỳ vọng mật độ 0, nhận 1 khi có một vùng vá trên tuyến và các lỗi ngoài phạm vi. Các bước kiểm chuyển nguồn phía sau chưa chạy trong lần này. Code sau đó có thêm lọc `REPAIR_PATCH` ở `DefectWorkflowRepository.Sources.cs`. Kết quả chạy lại ghi bên dưới.
- Hai ca W09 và W11 từng thất bại trên bản 14:25 đều **đã đạt** trên bản 14:30. W09 trả `reason_required` khi thiếu lý do. W11 kiểm phiên xác minh SHA-256 thay vì chỉ nhận rowversion 8 byte. Hai ca kho lỗi và mật độ rỗng ban đầu trả 404 cũng đã đạt. Không cộng dồn các lần chạy trùng nhau.

**Giới hạn.** Chỉ kiểm mã cục bộ và ca chọn lọc trên ngày 14/12/2026. Chưa chạy toàn bộ test của dự án, chưa kiểm server, chưa chứng minh người dùng thao tác được toàn bộ trên thiết bị thật. Không sửa code, Google Docs, cấu hình triển khai hoặc DB dùng chung. Hai lượt tự rà gồm đối chiếu biên bản với đặc tả và đọc lại code cùng kết quả kiểm thử. Chưa có review độc lập.
