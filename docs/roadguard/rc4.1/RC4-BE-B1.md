# B1 · Chính sách Fast Track theo dự án và phép đo

Ngày 14/12/2026 · Đã giao phân tích và lập kế hoạch cho Anh. Dừng trước Implement theo yêu cầu trưởng nhóm. Thiết kế API và SQL là PROPOSED. Chưa giao quyền ghi file chung.

## Căn cứ và ranh giới

Nhánh anh, HEAD add85b313d848290a9b0d303c2be9b5a896c06c4. Mốc origin/develop cục bộ 355e70daf2a347d752fe239c65403ea6c8379d02. Đọc RC4 01-BE-SPEC mục B1, DB02, A01/A03/A26/A42, planning/development/RC4-BE-CATALOG.md và bản RC4.1 WEB/openapi.yaml. Danh sách thay đổi có sẵn ở cuối. B0 là điều kiện đầu vào. Không ghi đè B0, không đổi FE, triển khai máy chủ hay xóa dữ liệu.

CURRENT_VERIFIED · RepairPoliciesController phục vụ repair-policies theo loại. RepairPolicyRevision có DefectTypeCode, liên kết quyền cũ dùng PolicyRevisionId. FastTrackOfflineAuthority còn giới hạn issuedAt + 24 giờ. W01 đã có tuyến đọc danh mục, W02–W06 là tài nguyên mới. Không tuyên bố tương thích chỉ vì trùng đường dẫn.

## Specify · TARGET_CONFIRMED

- PM quản lý một chính sách cho một dự án, gồm đúng ALLIGATOR_CRACK, LONGITUDINAL_CRACK, OBLIQUE_CRACK, POTHOLE, REPAIR_PATCH, TRANSVERSE_CRACK. Không cho Supervisor đổi danh mục. Bản chưa đủ không dùng giao khảo sát, đo hoặc NORMAL. UI đưa PM tới cấu hình và giữ lựa chọn. BE kiểm lại khi tạo và giao.
- Kiểm theo tập mã hoạt động. Thiếu mã danh mục khác với thiếu dòng chính sách. Không suy diễn đủ khi số dòng bằng sáu. Mỗi dòng khai báo chế độ. NORMAL_ONLY và OBSERVE không cấp quyền sửa nhanh. CONDITIONAL cần phương pháp, ngưỡng và checklist hợp lệ. Đọc đúng bản đã gắn khi giao kể cả đổi Crew trước nhận.
- Khi còn nhiệm vụ Crew có thể dùng chính sách, kể cả chờ đồng bộ, khóa thao tác thay chính sách trong dự án. Tách khóa này khỏi khóa tuyến NORMAL đến W31. Không tự mở khóa vì trễ hạn. A01 thử phát hành V2 khi đang giữ V1 phải thất bại. Sau giải phóng, nhiệm vụ mới dùng V2. Hồ sơ cũ tiếp tục đọc V1.
- Mobile nhận việc online, lưu bản đã gắn để tính offline. Không cần nhiệm vụ sửa riêng cho lỗi đủ Fast Track. Tính từng lỗi độc lập. Crew chỉ nhập dài, rộng, sâu nguyên dương theo mm. Thể tích m³ = dài × rộng × sâu / 1 000 000 000. Dùng số chính xác, kiểm tràn trước nhân, tối đa 9 chữ số thập phân. BE tính lại khi đồng bộ. Không dùng số m³ từ client để cấp quyền. Ổ gà đạt khi cả bốn đại lượng ≤ từng ngưỡng và mọi mục bắt buộc là true. Nứt dùng độ mở nhỏ hơn ngưỡng loại trừ. Không tự đặt ngưỡng từ ví dụ.
- Bỏ trần quyền Fast Track 24 giờ cho quyền mới. Chỉ bắt đầu sửa nhanh trong thời hạn nhiệm vụ, chính sách và bảo hành của đoạn. Tách thời điểm thực hiện và thời điểm nhận dữ liệu. Nhận hồ sơ trễ, hiển thị trễ cho PM và Sup. Không tự duyệt. Gói NORMAL giao hợp lệ vẫn phải hoàn thành và làm lại sau hết bảo hành. Không mở quyền sửa nhanh mới khi đã hết hạn.

## Clarify · Hợp đồng đề xuất RC4.1

Đường dẫn gốc /api/v1/projects/{projectId}/fast-track-policies. Mọi ID phải thuộc dự án và đúng phạm vi người dùng. Không mở quyền PM cho Crew. Kiểm quyền cả khi phát lại lệnh.

| ID | Thao tác và dữ liệu | Kết quả |
|---|---|---|
| W01 | GET /api/v1/catalog/defect-types, PM và Supervisor | 200 danh sách code/name lấy từ B0 |
| W02 | PM GET /current | 200 kể cả chưa sẵn sàng. current null nếu không dùng được, missingCodes chỉ mã thiếu. ready độc lập editLocked. headRevisionId giữ nền cuối kể cả khi hết hạn |
| W03 | PM POST /drafts, baseRevisionId null lần đầu, rules, methods và thời hạn theo YAML | 201 draftId, version, missingCodes. Lưu nháp mới, không ghi đè revision |
| W04 | PM GET /drafts/{draftId} | 200 chi tiết nháp và ETag cho W05. Nền lần đầu được null |
| W05 | PM POST /drafts/{draftId}/publish | 201 revisionId, revisionNo, effectiveAt, version. Gửi If-Match từ W04 |
| W06 | PM hoặc Supervisor GET /revisions/{revisionId} | 200 bản bất biến theo hồ sơ, không trả bản mới thay thế |

W03/W05 yêu cầu Idempotency-Key. Thiếu điều kiện 428, ETag sai 412, nội dung sai 422. 409 policy_in_use khi khóa, stale_policy khi nền đổi, idempotency_conflict khi đổi nội dung cùng khóa. W05 trả 409 catalog_mismatch khi thiếu mã hoạt động, policy_incomplete khi thiếu dòng. Dùng application/problem+json và correlationId. Kiểm lỗi 401/403/404 trước khi tiết lộ dữ liệu. Xem từng schema, header và ví dụ trong WEB/openapi.yaml.

## Dữ liệu và tranh chấp · PROPOSED

Tách header nháp, revision bất biến, dòng theo revision, con trỏ theo project và bản ghi phát lại lệnh. Unique (projectId, revisionNo), (revisionId, code), một head mỗi dự án. FK cùng dự án, rowversion trên dữ liệu có thể đổi. Giữ dữ liệu và FK theo loại cũ. Không ghép tự động sáu revision rời. Dự án chưa đủ yêu cầu PM phát hành lại trước giao mới. Tách đường đọc lịch sử khỏi lệnh cũ, chặn ghi xuyên khóa từ API cũ.

Trong một giao dịch tuần tự theo dự án, kiểm quyền và khóa lệnh, phát lại cùng nội dung nếu đã thành công, đọc lại head, khóa Crew, danh mục, nháp và token. Ghi revision, sáu dòng, con trỏ, lịch sử PM và kết quả lệnh cùng lúc. Lỗi giữa chừng phải rollback toàn bộ. B2 phải dùng cùng điểm khóa khi giao và gắn revision. Nếu giao thắng, publish bị khóa. Nếu publish thắng, không giao theo bản nền cũ. Không bật giao thật khi chưa nối B2. Huy điều phối migration, snapshot, DI, OpenAPI chính thức và Postman. Chỉ kiểm SQL cô lập. Khôi phục bằng ngừng ghi mới, giữ bản lịch sử, kiểm bản sao trước khi đổi schema.

## Điểm còn mở trước tích hợp

- PROPOSED · W02 trả latestDraftId của nháp chưa phát hành mới nhất trong dự án theo quyền PM, null nếu trống. W04 mở lại, W06 xem lịch sử từ hồ sơ. Chưa coi việc bỏ danh sách các bản là quyết định đã duyệt.
- UNKNOWN · Nguồn mapping routeId sang nhiều roadSectionIds cần xác minh ở B2. Không lấy ID đoạn làm ID tuyến. Không dùng GET work-package để mở thêm quyền.
- PROPOSED · Chủ hợp đồng xác nhận mã lỗi mới và tương thích đường ghi cũ trước công bố. Huy duyệt thay đổi chung trước tích hợp. Chưa có kết quả kiểm thử B1 hay xác minh triển khai.

## Trạng thái ban đầu

~~~text
 M RoadGuardSystem.API/Controllers/DefectTypeAdministrationController.cs
 M RoadGuardSystem.API/Controllers/DefectTypesController.cs
 M RoadGuardSystem.API/Extensions/ManualSwaggerContracts.json
 M RoadGuardSystem.Repositories/Implementations/Defects/DefectTypeAdminRepository.cs
 M RoadGuardSystem.Repositories/Implementations/Defects/DefectWorkflowRepository.cs
 M RoadGuardSystem.Repositories/Implementations/Repairs/RepairPolicyRepository.cs
 M RoadGuardSystem.Repositories/Interfaces/Defects/IDefectTypeAdminRepository.cs
 M RoadGuardSystem.Services/Implementations/Defects/DefectTypeAdminService.cs
 M tests/RoadGuardSystem.ApiTests/Authentication/ManualSwaggerContractTests.cs
 M tests/RoadGuardSystem.ApiTests/Defects/DefectTypesHttpTests.cs
 M tests/RoadGuardSystem.ApiTests/Inspections/FieldDueAtHttpTests.cs
 M tests/RoadGuardSystem.ApiTests/Projects/WebPmCoordinationHttpTests.cs
 M tests/RoadGuardSystem.ApiTests/Repairs/AssignSourceResponsibilityHttpTests.cs
 M tests/RoadGuardSystem.ApiTests/Repairs/H4RepairPolicyHttpTests.cs
 M tests/RoadGuardSystem.ApiTests/Reports/Huy01ReporterReportsApiTests.cs
 M tests/RoadGuardSystem.ApiTests/RoadGuardSystem.ApiTests.csproj
 M tests/RoadGuardSystem.IntegrationTests/Offline/H5FtPolicySnapshotSqlTests.cs
 M tests/RoadGuardSystem.IntegrationTests/Repairs/H4RepairPolicySqlTests.cs
 M tests/RoadGuardSystem.IntegrationTests/Repairs/LD07RoadCoverageSqlTests.cs
 M tests/RoadGuardSystem.IntegrationTests/RoadGuardSystem.IntegrationTests.csproj
 M tests/Shared/ND01OriginalWindowFixture.cs
?? RoadGuardSystem.BusinessObjects/Catalogs/FixedDefectCatalog.cs
?? docs/diagrams/
?? docs/superpowers/plans/2026-12-13-roadguard-handoff/
?? docs/superpowers/plans/2026-12-13-roadguard-huong-dan-sua-docs.md
?? docs/superpowers/plans/2026-12-13-roadguard-review-severity.md
?? docs/superpowers/plans/2026-12-14-rc4-be.md
?? docs/superpowers/plans/2026-12-14-roadguard-be-review.md
?? docs/superpowers/plans/2026-12-14-roadguard-handoff-RC3/
?? docs/superpowers/specs/2026-12-13-roadguard-5-van-de.md
?? docs/superpowers/specs/2026-12-13-roadguard-6-van-de.md
?? docs/superpowers/specs/2026-12-13-roadguard-phuong-an-rut-gon.md
?? planning/development/RC4-BE-CATALOG.md
?? tests/RoadGuardSystem.UnitTests/Defects/FixedDefectCatalogTests.cs
?? tests/Shared/FixedDefectCatalogFixture.cs
~~~
