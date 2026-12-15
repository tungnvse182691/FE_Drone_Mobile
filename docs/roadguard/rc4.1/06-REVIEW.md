> RC4.1 · PROPOSED · Đọc GET-RC4.1.md ở gốc gói trước. Nội dung RC4 bên dưới là mốc đối chiếu. Chưa triển khai B1.

# Biên bản đối soát RC4 · 14/12/2026

## Kết luận giao việc

Đủ dữ liệu cho thiết kế giao diện, kiểm thử hợp đồng cách ly, lập kế hoạch BE và sửa báo cáo. Các API thay đổi cần BE xác nhận và kiểm trên môi trường tích hợp trước khi ghi nhận tính năng đã hoàn thành.

| Đối tượng | Bằng chứng và phạm vi |
|---|---|
| BE hiện hành | develop `355e70daf2a347d752fe239c65403ea6c8379d02`. Trích ngoại tuyến qua MVC và Swagger từ assembly, 300 đường dẫn, 347 thao tác, 588 schema, gom 14 tag. Giữ tên controller trong x-controller-tag. Mã be_ là mã tra cứu của gói. |
| Nhánh làm việc | anh `add85b31` có 2 commit riêng và thiếu 1 commit develop liên quan worker xác minh tệp. Rà diff và đồng bộ có kiểm soát trước khi viết BE. Giữ bản thảo docs và diagram hiện hữu. |
| Hai FE | Web main `39f8ec87b46c5bc1cb57cdd693445879765c8f21`. Mobile main `594e10e52e806d50657bc3deab976d3718fdb7bc`. Đã đối chiếu AGENTS.md và đường dẫn tệp màn hình trên hai mốc. Tên màn hình trong gói là gợi ý tổ chức. Chưa chỉnh repo. |
| AI và tài liệu | BE ghim AI `1d101f5b`, AI main `3d6ed5e7`. Trọng số FT95 trong Git trùng nhau, không khẳng định pipeline hoặc benchmark giống nhau. Đã đối chiếu phần chữ và bảng 7 Word cùng 2 workbook RP5. Chưa kiểm trực quan toàn bộ hình, PDF, bản in, slide và Figma. |
| Kiểm thử đã có | Trên snapshot BE đã đối chiếu 1.940 tệp C# với commit. Lần đầu 1.487 đạt, 15 lỗi do thiếu fixture, solution và cấu hình font. Sau bổ sung trong vùng tạm, báo cáo ready_net8.0_20261214010519.trx ghi 1.502/1.502 UnitTests đạt. Đây là kết quả của mã hiện hành trước RC4. |
| Phạm vi mới | 74 mã W/M, 72 cặp method/path. 16 cặp đã có đường dẫn, 56 cặp mới. 2 GET dùng chung. Mobile còn tham chiếu riêng một API nhật ký ký hiện hành. Trùng đường dẫn không chứng minh tương đương hành vi. |
| Tự kiểm lượt 1 | Đối chiếu bảo hành, khóa, quyền duyệt, nhiễu GPS, bộ ảnh, chuyển người, khôi phục biên nhận và tiến độ nhiều nguồn. Bổ sung mẫu hai vòng D1/D2. Tách mẫu kết quả FIELD của Crew khỏi nguồn Reporter. |
| Tự kiểm lượt 2 | Đọc lại ba OpenAPI. Kiểm 503 ví dụ Web và 393 ví dụ Mobile theo schema. Kiểm quyền theo vai trò và đường đến 32 màn hình, mã lỗi, tham chiếu ca, 9 mẫu thể tích và 10 mẫu GPS. Có 49 tình huống thiết kế, 41 liên quan Web và 40 liên quan Mobile, có giao nhau. |
| Còn phải chạy | Chưa chạy các luồng RC4 trên BE/FE, giao dịch SQL đồng thời, migration, MinIO, thiết bị, GPS thực địa, hiệu năng, AI mới hoặc E2E server. Chưa có kiểm tra độc lập. Các schema mới được thiết kế từ đặc tả và ví dụ, chưa phải DTO được triển khai. |

## Chạy lại kiểm tra tĩnh

Tại thư mục bản đầy đủ, dùng Python với PyYAML 6.0.4, openapi-spec-validator 0.9.0 và openapi-schema-validator 0.9.0. Chạy `python verify.py` không dùng tùy chọn tối ưu hóa. Chương trình chỉ đọc tệp cục bộ. Các quy tắc cần kiểm tra giao dịch hoặc quyền máy chủ vẫn phải thử trên hệ thống.

## Đối chiếu nghiệp vụ với mã hiện hành

Các vị trí dưới đây là kết quả đọc mã tại các commit trong 06-REVIEW.md. Chúng xác định phạm vi sửa và kiểm thử. Chưa có kết quả chạy tính năng mới.

| Nhóm | Yêu cầu đích và việc phải kiểm | Điểm bắt đầu trong mã |
|---|---|---|
| Danh mục và chính sách | PM phát hành một phiên bản dự án đủ 6 mã cố định. Supervisor chỉ đọc. Chặn tạo và giao mọi việc Crew nếu thiếu, dẫn PM đến cấu hình. Ghim revision lúc giao đầu, không ghi đè lịch sử. TARGET_CONFIRMED: khi còn task Crew có thể dùng revision hiện hành, kể cả chờ đồng bộ, PM bị chặn tạo/chỉnh/phát hành revision mới; sau khi task liên quan đóng mới phát hành revision kế tiếp. Chặn cả đường ghi cũ. | BE `DefectTypesController.cs:24`, `DefectTypeAdministrationController.cs`, `RepairPoliciesController.cs`. Web `src/api/services/defectTypeAdminService.ts:15–23`, `fastTrackService.ts:176,187,239–246`. |
| Giao và chuyển Crew | Một việc Crew đang giữ tuyến. Không giao chồng khảo sát, đo, xác minh hoặc NORMAL theo cả hai chiều. A chưa nhận hoặc đã từ chối mới được đổi một lần. PM xác nhận đã liên hệ trong một popup. Hủy không mất lượt. B chỉ nhận. Mọi loại việc nhận online rồi mới làm offline. | BE `FieldInspectionWorkflowRepository.Business.cs:37–103`, `OfflineWorkflowRepository.Sync.cs:415–418`, `OfflineWorkflowEngine.cs:56,74–81`. Mobile `src/api/crewOfflineField.ts:78,117`, `crewFastTrackP1Contract.ts:156`, `crewFieldTaskRecovery.ts:21,36`, `src/offline/crewSignedSync.ts:126`. Gỡ cả nhánh nhận lại bằng FIELD_ACCEPT. |
| Chuyến khảo sát và nguồn | SURVEY có thể 0 lỗi. FIELD phải trả từng điểm về đúng R17, kể cả không phát hiện. Khung AI chỉ thành lỗi sau PM xác nhận. Một lỗi thực tế có nhiều nguồn. R17 có D1 và D2, R18 chỉ D1. Khi D1 hoàn thành thì R18 hoàn thành, R17 vẫn 1/2. Heatmap đếm mã lỗi thực tế. | `FieldInspectionTask.cs:20,142–159` còn cần DefectId. `CaseWorkflowRepository.cs:158–192` còn từ chối nguồn FIELD/DRONE trong nhánh kết luận và so tập lỗi giữa các báo cáo. Rà `Huy01IntegrationConfiguration.cs:231,243–251`, `ReporterRepairProgress.cs:15–57`. |
| Fast Track từng lỗi | Không yêu cầu tạo trước việc sửa. Lỗi mới phát hiện khi khảo sát, đo hoặc sửa NORMAL được sửa ngay nếu đủ chính sách trong tuyến. Nếu PM yêu cầu thi công lại thì chuyển cùng mã sang NORMAL, không sửa nhanh lần hai. Nếu đang có gói NORMAL thì giữ nguyên mẫu số gói đó, đưa lỗi về kho cho đợt sau. | `UploadPersistenceService.FieldAdmission.cs:23–29` kiểm giai đoạn AFTER. `RepairPolicyAndAuthorization.cs:36,73` đối chiếu chiều điều kiện dừng với checklist đạt. Không mặc định thiếu dữ liệu là đạt. |
| Thời gian và offline | Không giữ giới hạn Fast Track 24 giờ hoặc chặn nộp chỉ vì quá 72 giờ. Bắt đầu sửa nhanh mới cần nhiệm vụ, chính sách đã gắn và bảo hành đoạn còn hiệu lực. Không xóa điều kiện nguồn, chữ ký, hạn kỹ thuật tệp hoặc quyền truy cập. | `FastTrackOfflineAuthority.cs:18`, `RepairPolicyAndAuthorization.cs:172,189,202`, `FastTrackOfflineWindow.cs:16–19`, `DeadlineClock.cs:61–62`, `OfflineWorkflowRepository.Sync.cs:266,430–433`. Mobile `src/api/crewFastTrackP1Contract.ts:52–54,140–141`, `crewOfflinePreparation.ts:40–43`. |
| Gói NORMAL | Một gói, nhiều lỗi, mỗi lỗi có phương án và bằng chứng riêng, một phân công. Trước sửa, Sup xem từng lỗi, trả một dòng thì trả cả bản, PM trình lại đủ. Sau sửa, PM chỉ chấm khi gói nộp đủ, trả riêng dòng chưa đạt. | `RepairPackage.cs:11,26,35,43` đang neo vào một DefectId. Rà cả giới hạn DB, truy vấn chi tiết, khóa giao và cách tổng hợp hoàn thành. Web `src/pages/(sup)/proposal-approval/ApprovalDetailHeader.tsx:104` còn “Duyệt nhanh tất cả mục”. Kiểm đường gửi thực tế, không suy diễn từ nhãn nút. |
| Gói vượt ngày bảo hành | Kiểm mốc giao tại W28 rồi giữ nghĩa vụ gốc. Không áp lại kiểm tra cấp quyền mới để chặn nhận, đồng bộ, làm lại hoặc nghiệm thu gói cũ. Không tự xóa hồ sơ của gói còn mở. | `RepairWorkflowRepository.Execution.cs:95–107` nằm trong nhánh Fast Track. `RepairEligibilityRepository.cs:58–60` dùng RepairFtEligibility. Hai vị trí này không chứng minh NORMAL đã bị chặn. Kiểm riêng `RepairWorkflowRepository.Offline.cs:44–62`, `RoadCoverageResolver.cs:64`, `RetentionRepository.cs:245–247` và kiểm thử xuyên ngày hết hạn. |
| GPS và ảnh | Tách sai số thiết bị, khoảng cách đến tim tuyến và khoảng cách ảnh hoàn công đến lỗi. Kiểm từng ảnh, không lấy trung bình để che ảnh ngoài phạm vi. | `FieldLocationComparison.cs:17,61–68` dùng 100 m và ảnh xa nhất. Mobile `src/api/reporterValidation.ts:8,11` giới hạn Reporter hai ảnh mỗi lượt. Không áp mức tối thiểu của Crew cho Reporter. |

### Quy tắc cần giữ thống nhất trên các màn hình

- **Trễ hạn.** Hết giờ chưa nộp thì PM/Sup thấy trễ và tuyến vẫn bận. Không tự ghi đã nộp. Hồ sơ hợp lệ gửi muộn vẫn đi tiếp, không bắt nhập lý do. Ghi riêng giờ hoàn tất có căn cứ và giờ BE nhận thành công lần đầu. Bằng hạn tính đúng giờ, không đủ căn cứ thì để trống kết luận thi công trễ. M07 chưa mở tuyến. M09 đóng chuyến đủ điều kiện. M10 chỉ mở duyệt NORMAL. W31 mới mở tuyến NORMAL.
- **Ảnh.** Mỗi lỗi khảo sát hoặc đo tối thiểu 3 ảnh. Sửa cần ít nhất 3 trước và 3 sau khác nhau. Cho dùng bộ trước vừa đo cùng lỗi, cùng chuyến và cùng vòng. Không dùng ảnh từ chuyến trước. Không thêm ảnh sau chốt. Khảo sát 0 lỗi không cần tạo ảnh giả. PM có thể duyệt từng kết quả khảo sát và Fast Track đủ dữ liệu ngay sau đồng bộ.
- **GPS.** Sai số điện thoại tối đa 60 m là tiêu chí chất lượng của dự án. Reporter và lỗi Crew mới phải cách tim tuyến tối đa 60 m và nằm giữa hai đầu tuyến. Ngoài phạm vi, Sup chọn dự án khác hoặc yêu cầu Reporter bổ sung trên cùng báo cáo rồi đánh giá lại. Điểm mới ngoài tuyến bảo hành không thuộc chuyến. GPS không tự ghép hai lỗi. Ảnh NORMAL giữ mã lỗi, đến 60 m nộp bình thường, trên 60 đến 120 m cảnh báo vẫn nộp, trên 120 m lưu nháp và chặn gửi. Bản đồ hiện vòng 60 m. Fast Track dùng GPS trước sửa. Không đổi mốc 100 m gợi ý trùng Reporter thành mốc điều phối.
- **Mức độ và phép tính.** PM ghi mức độ để ưu tiên và lọc, không dùng làm tiến độ hoặc thay điều kiện Fast Track. Ổ gà nhỏ nhập dài, rộng, sâu theo mm. Mobile tự tính `V (m³) = dài × rộng × sâu / 1.000.000.000`, BE tính lại. Ví dụ 500 × 300 × 40 mm được 0,006 m³. Đạt cả bốn giới hạn và checklist mới được sửa. Không cộng tổng m³ làm điều kiện chặn. Giới hạn demo không phải chỉ dẫn thi công. Nứt dọc/ngang dùng quy tắc riêng, không ép nhập thể tích. Nứt mạng và nứt xiên chuyển PM, vùng vá chỉ quan sát và xác minh.
- **Drone.** Một nhiệm vụ 10 km có bốn chặng 3 + 3 + 3 + 1 km. Đoạn 2,6–3,4 km nhận 400 m từ mỗi chặng đầu trên cùng dải. Đối soát hợp khoảng theo từng đoạn, bề rộng và dải. Không cộng trùng hoặc đếm số clip thay cho độ phủ. Thay chặng 3 giữ ba chặng còn lại, không tính hai phiên bản clip. Điều hướng tới tuyến hoặc đoạn, bỏ điểm tiếp cận riêng.


## Rà soát DB và trường dữ liệu có thể gây lỗi khi chỉnh BE

**CURRENT_VERIFIED** · Đọc entity, EF configuration và constraint tại snapshot `355e70daf2a347d752fe239c65403ea6c8379d02`. Đây là hiện trạng mã, chưa phải kết quả chạy trên database triển khai.

| Mức | Điểm rủi ro | Hệ quả nếu sửa trực tiếp | Điều kiện bàn giao |
|---|---|---|---|
| Cao | `FieldInspectionTask.DefectId` bắt buộc trong entity, factory, FK, index và check nguồn | SURVEY toàn tuyến không có lỗi không tạo hoặc không kết thúc được | Tách task tuyến khỏi result hoặc nullable có điều kiện, giữ defect ở result, chạy test 0 lỗi |
| Cao | `RepairPackage.DefectId` bắt buộc và scope trigger yêu cầu mọi item cùng lỗi | Gói NORMAL nhiều lỗi bị từ chối hoặc phải gán lỗi đại diện sai | Package cấp project/route, item/obligation giữ defect, migration giữ package cũ |
| Cao | Policy revision/draft chứa một `DefectTypeCode` | Publish thiếu loại, giao task thiếu policy hoặc pin sai V1/V2 | Header + sáu rule rows, unique mã, publish atomic, pin theo task |
| Cao | Check `TaskMode`, `SourceKind`, `Purpose`, `SurveyId`, `RepairItemId` | FIELD, Fast Track phát sinh mới hoặc verification bị SQL constraint chặn | Source/mode/purpose matrix và migration test trước khi nới constraint |
| Cao | Assignment unique active chỉ chống hai assignment active | Không đủ để bảo đảm chuyển một lần, chống accept đua và loại hồ sơ Crew A | Transaction + rowversion + transfer history + admission theo current assignment |
| Cao | Unique origin/source link | Replay hoặc tự ghép GPS có thể gắn nhầm R17/R18 hoặc vi phạm unique | Identity chain gồm sourceResultId, pointId, case/report, localDefectId và origin |
| Cao | Evidence key không đếm tối thiểu 3 ảnh | Payload cũ hoặc SQL cũ có thể seal thiếu ảnh | Seal/readiness kiểm 3 khảo sát, 3 before và 3 after theo defect/round |
| Trung bình | GPS precision, SRID và accuracy nằm ở nhiều bảng/JSON | BE và Mobile khác ngưỡng 60 m, ảnh sai vị trí hoặc không truy vết được | BE tính lại, lưu accuracy/distance/route version, không ghép bằng GPS |
| Trung bình | `decimal(19,6)` measurement và `decimal(20,6)` policy | Sai đơn vị, overflow hoặc volume FE khác BE | Decimal conversion chuẩn, volume derived, kiểm biên và overflow |
| Cao | Immutable triggers, FK Restrict, rowversion và unique origin trên lịch sử | Sửa D1 hoặc ảnh cũ làm migration fail hoặc phá audit | Append-only round/attempt/decision, backfill không ghi đè |
| Cao | Chưa thấy unique route lock tương ứng với quyết định khóa tuyến | Hai nhiệm vụ trên cùng tuyến có thể tạo đồng thời | Route lock aggregate/unique key, transaction race test, W31 mới giải phóng |

**Kết luận** · Chưa có bằng chứng an toàn để sửa schema trực tiếp. Cần chốt ma trận nguồn trước, thiết kế migration additive, sao lưu và phục hồi thử. Không được dùng `DROP DATABASE` trên DB dùng chung hoặc vận hành. Database tạm chỉ được tạo lại sau khi xác nhận disposable và có bản sao lưu. Chưa chạy migration, SQL concurrency, live DB, MinIO hoặc thiết bị trong gói này.
