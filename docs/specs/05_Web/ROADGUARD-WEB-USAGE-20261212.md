# RoadGuard Web — hướng dẫn sử dụng và đối chiếu Backend

Ngày đối chiếu 12/12/2026. Hướng dẫn thao tác dựa trên source Web Khoa và Backend develop đã ghim. Khi thao tác, chọn dự án được cấp quyền và dùng hồ sơ QA được Owner chỉ định. Các API trong bảng tính từ `/api/v1`. Với lệnh có phiên bản, tải lại nguồn khi nhận 412. Khi mất phản hồi sau khi gửi, đọc lại receipt và giữ nguyên khóa idempotency, nội dung và ngữ cảnh của lệnh đang chờ.

## Mốc kiểm tra Git và Ubuntu

| Nguồn | SHA upstream | Bản checkout local khi bắt đầu |
| --- | --- | --- |
| Backend [develop][be] | `d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff` | `develop` tại `be3e32238db585e400add56a31eda472438b738f`, ahead 28, behind 57, có ba seed Operator untracked. Đối chiếu contract từ upstream. |
| [Web Khoa][khoa] | `717ce802fc313ac4e906f54b92b1d9fd2df8f0a9` | Đọc Git object trong repo Web hiện có. |
| [Web Owner][owner] | `39f8ec87b46c5bc1cb57cdd693445879765c8f21` | Repo local Web ở nhánh `tung`, `2e30b0e5c13c8886c3f0e9d5aa6e8ef331701a60`, sạch. |
| [Mobile main][mobile] | `a91042b2badbf55a5d463379a5e0d04002b12bfb` | `main` tại `347677cc298d89a5a88763ca8831f4d854ddeb81`, ahead 20, năm đường dẫn untracked và không có tracked WIP. |

Ubuntu trả HTTP 200 cho `/health` và `/api/v1/auth/web/csrf`. OpenAPI/Swagger public trả 404, SSH LAN hết thời gian chờ nên SHA đang chạy **chưa xác minh**. Ref từ xa `deploy` là `509d17efc86336094dd9cd53032a59cc5a546a16`, trước bản sửa GPS `d029cd12`. Trạng thái phát hành bản sửa GPS trên Ubuntu vẫn cần bằng chứng từ release manifest hoặc image đang chạy. Các kết quả dưới đây là đối chiếu source và HTTP đọc, chưa chạy hành trình ghi trên Ubuntu.

## Đăng nhập và menu

Mở `/login`, dùng tài khoản được cấp. Web bootstrap CSRF, gọi `POST /auth/web/login` bằng luồng cookie, lấy CSRF của phiên đăng nhập, rồi đọc `GET /auth/web/session`. Mời lần đầu đi qua trang chấp nhận lời mời, xem trước và đặt mật khẩu. Nếu server yêu cầu đổi mật khẩu, hoàn thành tại `/force-change-password` trước khi vào dashboard. PM vào `/pm/dashboard`, Giám sát vào `/sup/dashboard`. Dashboard dùng để chọn ngữ cảnh dự án và mở hồ sơ cần xử lý. Menu và quyền thao tác còn phụ thuộc membership, trạng thái, nhiệm vụ được giao và quyền từng nguồn. [Router][router] · [Menu và route con][navigation] · [Auth Web][web-auth]

| Chức năng | PM | Giám sát |
| --- | --- | --- |
| Tổng quan | `/pm/dashboard`, việc cần làm và chỉ số dự án | `/sup/dashboard`, hàng chờ và giám sát danh mục |
| Danh mục dự án | `/pm/projects`, mở dự án, phiên bản tuyến và hồ sơ | `/sup/projects`, tạo dự án, bàn giao, bảo hành, đóng hồ sơ vận hành theo quyền |
| Tim tuyến và phân đoạn | `/pm/alignment`, bản nháp, preview, trình tuyến, phân đoạn | `/sup/alignment`, thẩm duyệt hồ sơ hình học và tác động |
| Khảo sát Drone | `/pm/surveys`, tạo đợt, giao, xem chi tiết, chấm hồ sơ và đóng đợt | `/sup/surveys`, theo dõi chuyến bay, dữ liệu nguồn, GPS/AI theo quyền |
| Tiếp nhận lỗi | `/pm/ai-inbox`, bộ lọc nguồn AI/Reporter, xác minh hồ sơ | `/sup/cases`, tiếp nhận, theo dõi và điều phối Case theo quyền |
| Fast Track | `/pm/fast-track`, xem điều kiện, giao và đọc lại công việc | `/sup/fast-track`, giám sát và theo dõi thông báo |
| Gói sửa chữa | `/pm/proposals`, tạo gói/hạng mục, chi tiết và phân công | `/sup/proposals`, xét hạng mục Normal trong phạm vi được duyệt |
| Nghiệm thu | `/pm/acceptance`, chi tiết đợt và hồ sơ minh chứng | `/sup/acceptance`, theo dõi nghiệm thu và nhiệm vụ đóng đợt được phân quyền |
| Hiện trường | `/pm/field-tasks`, giao đo, đọc bản nộp và review | `/sup/field-tasks`, giám sát nhiệm vụ và bằng chứng hiện trường |
| Ngoại tuyến | `/pm/offline`, thiết bị, gói, cấp quyền, kết quả đồng bộ | `/sup/offline`, theo dõi và xử lý theo thẩm quyền. Cả hai có màn kết quả/xung đột tại `conflict-center`. |
| Báo cáo | `/pm/reports`, KPI, thống kê, yêu cầu hồ sơ xuất | `/sup/risk-analytics`, KPI, rủi ro và hồ sơ |
| AI và kiểm định | `/pm/research-validation`, thử nghiệm, nguồn và kết quả | `/sup/research-validation`, kiểm định; `rpt-09` mở chi tiết đối soát ở cả hai workspace |
| Nhật ký | `/pm/audit-trail`, xem nguồn thay đổi, phiên bản và actor | `/sup/audit-trail`, đối soát cùng các nguồn được phép |
| Lưu trữ và hệ thống | `/pm/retention`, hồ sơ lưu trữ của dự án | `/sup/system-control`, lưu trữ, legal hold và danh mục cấu hình theo quyền |
| Nhân sự | `/pm/personnel`, thành viên và vai trò dự án | `/sup/personnel`, lời mời, thiết lập PM chính, quyền và nhân sự |
| Thiết bị Drone | Chọn Drone khi giao chuyến bay theo danh mục hợp lệ | `/sup/drones`, danh mục và trạng thái Drone |
| Hộp thư và hồ sơ | `/pm/notifications`, mở nguồn; `/pm/profile`, xem/sửa hồ sơ cá nhân | `/sup/notifications` và `/sup/profile`, theo phiên Giám sát |

Operator, Crew và Reporter thao tác qua Mobile. Reporter tạo tài khoản bằng email và OTP, nộp phản ánh và xem phản ánh của mình. Operator nhận nhiệm vụ được giao, bay và nộp dataset. Crew nhận nhiệm vụ, đo hoặc thi công theo mode, gửi minh chứng và bổ sung. Worker GPS/AI và API đọc công bố công khai có ngữ cảnh riêng ngoài hai workspace Web. [Ma trận role][roles]

## Dự án, tuyến và phân công

| Ai và ở đâu | Thao tác và điều kiện | API và kết quả | Tiếp theo |
| --- | --- | --- | --- |
| Giám sát · Danh mục dự án | Tạo dự án, chọn PM chính, ngày bàn giao/bảo hành, đính PDF staging đủ quyền | `POST /projects/handover-upload-intents`, multipart và upload `VERIFIED`, rồi `POST /projects`. Đọc lại ID, PM và bằng chứng bàn giao. | PM vào chi tiết dự án |
| Giám sát · Nhân sự | Mời tài khoản đúng role, đặt PM chính hoặc thêm thành viên đang hoạt động | `POST /invitations`, `PUT /projects/{p}/primary-project-manager`, `POST /projects/{p}/members`. Thành viên nhận quyền theo nguồn hiện hành. | Người nhận mở lời mời và đặt mật khẩu |
| PM · Tim tuyến & Phân đoạn | Tạo hệ tuyến/bản nháp, khai báo CRS và hình học, kiểm preview rồi trình hồ sơ hiện hành | `POST /projects/{p}/route-systems`, `POST /projects/{p}/road-geometry-drafts`, `POST .../{draft}/preview`, `POST .../{draft}/submit`. Phiên bản đã trình được ghim để review. | Giám sát |
| Giám sát · Thẩm duyệt tim tuyến | Đối chiếu bản đồ, phạm vi và tác động. Xác nhận hoặc từ chối với lý do trên bản đã trình | `POST /projects/{p}/road-geometry-drafts/{draft}/confirm\|reject`. Xác nhận tạo nguồn tuyến đã duyệt; từ chối lưu `REJECTED` và lý do. | PM chia đoạn hoặc chỉnh hồ sơ |
| PM · Tim tuyến & Phân đoạn | Preview, lưu và công bố bộ phân đoạn thuộc đúng phiên bản tuyến | `POST /projects/{p}/road-sections/{road}/versions/{v}/segment-sets/preview`, `POST .../segment-sets`, `POST .../segment-sets/{set}/publish`. Làm mới bộ phân đoạn công bố trước khi chọn scope. | PM giao khảo sát, FIELD hoặc sửa chữa |

Khi cần chỉ dẫn bản đồ, kiểm mốc gốc lý trình, route version, bộ phân đoạn và nguồn điểm. Hình học trao đổi theo GeoJSON WGS84 `[lon, lat]`. Bản đồ dẫn đường trên Mobile dùng nguồn của nhiệm vụ đã giao. [Tạo dự án][web-project] · [Nhân sự][personnel] · [Trình tuyến][geometry] · [Controller hình học][be-geometry]

## Khảo sát, GPS/AI, lỗi và công bố

| Ai và ở đâu | Thao tác và điều kiện | API và kết quả | Tiếp theo |
| --- | --- | --- | --- |
| PM · Đợt bay Drone → Tạo đợt | Chọn loại khảo sát, tuyến, phân đoạn/dải, thời gian, Operator và Drone hợp lệ. Định kỳ giao theo lượt, có bảo hành khi được yêu cầu. | `POST /projects/{p}/survey-plans`, `POST /projects/{p}/survey-tasks`. Lưu kế hoạch và nhiệm vụ được giao; kiểm tổng phạm vi tối đa 3.000 m. | Operator |
| Operator · Mobile → Nhiệm vụ | Mở nhiệm vụ đang được giao, nhận hoặc từ chối, xem phạm vi và điểm tiếp cận | `GET /me/survey-tasks`, `POST /survey-tasks/{t}/accept\|decline`. Làm mới trạng thái sau khi nhận hoặc trả nhiệm vụ. | Operator bay hoặc PM điều phối lại |
| Operator · Mobile → Nộp dữ liệu | Chọn MP4, máy bay và thời gian ghi hình. Màn hiện tại gửi video; Backend xử lý telemetry nhúng nếu đủ điều kiện. Nộp khi máy chủ xác minh file và metadata. | Multipart `/uploads` và PUT storage, sau đó `POST /survey-tasks/{t}/datasets`. Receipt dataset cho phép theo dõi GPS/AI riêng. | Worker, rồi PM |
| PM · Chi tiết đợt bay → Kiểm duyệt | Xem bản đồ, video, bằng chứng theo phân đoạn, trạng thái GPS/AI; đánh giá phân đoạn và khóa baseline khi đủ căn cứ | `POST /datasets/{d}/assessments`, `POST /projects/{p}/baseline-selections`. Đọc lại assessment và baseline đúng scope. | PM hoặc Worker |
| PM · Chi tiết đợt bay | Dời đợt/lượt, hủy hoặc giao lại nhiệm vụ khi điều kiện cho phép. Nếu hồ sơ thiếu, gửi yêu cầu bổ sung có phạm vi và nguồn. | `POST /survey-plans/{plan}/postpone` hoặc `.../occurrences/{o}/postpone`; `POST /survey-tasks/{t}/cancel\|reassign\|supplements`. Bổ sung gắn hồ sơ nguồn và cập nhật vòng xử lý của đợt. | Operator nhận việc bổ sung hoặc PM |
| PM · Chi tiết đợt bay | Hoàn thành khi có dataset và assessment hợp lệ, GPS/coverage đáp ứng guard | `POST /survey-tasks/{t}/complete`, rồi `POST /survey-plans/{plan}/complete` nếu kế hoạch đủ nguồn. Kết quả đọc lại `COMPLETED`. | PM xử lý nguồn lỗi hoặc xem lại baseline |
| Reporter · Mobile → Gửi phản ánh | Đăng ký/OTP nếu cần, thêm ảnh đã xác minh và vị trí, xem lịch sử trên Mobile | `POST /uploads` → multipart → `VERIFIED` → `POST /reports`. Phản ánh có ID thực, liên kết Case theo readback. | Người xử lý Case |
| PM/Giám sát · Hộp thư lỗi/Case | Mở nguồn có quyền, xem ảnh và vị trí, xử lý routing/triage đúng hàng chờ. Với nguồn AI, PM xem ứng viên và chọn quyết định hiện hành. | `POST /cases/{c}/routing-decisions`, `POST /cases/{c}/triage`, `POST /projects/{p}/candidate-decisions` khi phù hợp. Ghi quyết định nguồn, ứng viên mới cần xác minh. | PM xác minh hoặc trả tuyến xử lý |
| PM · Thẩm định hư hỏng | Xác minh chứng cứ và trạng thái Defect, kết luận hồ sơ theo quyền. Công bố khi Defect đủ điều kiện; thu hồi theo ID bản công bố. | `POST /cases/{c}/conclusions`; `POST /projects/{p}/defects/{d}/publications` hoặc `POST /projects/{p}/publications/{id}/withdraw`. Kết luận và bản công bố có trạng thái riêng, link công khai bị thu hồi trả 404. | PM chọn đo, sửa, theo dõi hoặc kết thúc xử lý |

Đợt đang mở cùng dự án, tuyến và loại khảo sát có thể tiếp giáp đầu mút. BE từ chối khoảng giao có chiều dài dương và trả ID đợt xung đột nếu có. Web hiển thị giới hạn và mã lỗi phạm vi. Worker nhận nguồn GPS/AI theo trạng thái và quyền của server. `/processing-jobs`, màn thực nghiệm mock và màn kiểm định là các đường theo dõi/kiểm chứng riêng. [Tạo và giao đợt][survey-create] · [Điều phối đợt][survey-actions] · [Controller Survey][be-survey] · [Case][triage] · [Luồng BE W03–W05][flows]

## FIELD, Normal và Fast Track

| Ai và ở đâu | Thao tác và điều kiện | API và kết quả | Tiếp theo |
| --- | --- | --- | --- |
| PM · Đo đạc hiện trường | Tạo FIELD với Defect OPEN, tuyến hiện hành, loại số đo, Crew và hạn. Giao lại/hủy dùng lý do và version hiện hành. | `POST /projects/{p}/field-inspection-tasks`; `POST .../{t}/reassign\|cancel`. Tạo nhiệm vụ `MEASURE_ONLY` hoặc cập nhật phân công theo guard. | Crew |
| Crew · Mobile → Chi tiết nhiệm vụ/Đo kiểm | Nhận, bắt đầu, đo và gửi hồ sơ có bằng chứng đủ điều kiện | `POST /projects/{p}/field-inspection-tasks/{t}/accept\|start\|submissions`. Bản nộp chờ review; nhiệm vụ `MEASURE_ONLY` chỉ thực hiện đo. | PM |
| PM · Đo đạc hiện trường → Duyệt | Xem bản nộp hiện hành, ghi căn cứ, chọn xác nhận, không có lỗi hoặc yêu cầu bổ sung | `POST /projects/{p}/field-inspection-tasks/{t}/reviews`. Bổ sung chuyển `SupplementRequired`; Crew dùng lineage của bản hiện hành để nộp revision. | PM chốt hồ sơ hoặc Crew bổ sung |
| PM · Gói sửa chữa | Tạo gói rồi hạng mục Normal với Defect hợp lệ, nghĩa vụ, phạm vi và phương án kỹ thuật | `POST /projects/{p}/repair-packages`, `POST .../{pkg}/items`. Hạng mục Normal chờ duyệt `AwaitingApproval`. | Giám sát có duty |
| Giám sát · Phê duyệt gói | Kiểm hồ sơ và phương án của hạng mục Normal với quyền/phiên bản hiện hành | `POST /projects/{p}/repair-packages/{pkg}/items/{i}/approve`. Đọc lại `ReadyToAssign`. | PM |
| PM · Gói sửa chữa → Phân công tổ đội | Chọn Crew đúng dự án, giữ ràng buộc Defect/tuyến và hạn | `POST /projects/{p}/repair-packages/{pkg}/items/{i}/assign`. Đọc lại task, assignment và vị trí được ghim. | Crew |
| PM · Điều phối nhanh | Chọn Fast Track đủ điều kiện BE, có BEFORE đúng nguồn, policy revision và binding phiên bản. Giao đo và sửa cho Crew. | API eligibility và `POST /projects/{p}/repair-packages/{pkg}/items/{i}/assign` theo đường giao tương ứng. Nhận task/binding và guard mới từ BE. | Crew; Giám sát nhận thông tin nếu đã được phân công nhận |
| Crew · Mobile → Thực hiện sửa chữa | Đo/đánh giá, START, FINISH và nộp hồ sơ AFTER đúng lần thi công. Nếu PM yêu cầu bổ sung, nộp revision thuộc cùng attempt. | `POST /projects/{p}/repair-packages/{pkg}/items/{i}/tasks/{t}/assessment\|execution-start\|execution-finish\|attempts`; bổ sung qua `.../attempts/supplements`. Hồ sơ sang bước review. | PM |
| PM · Nghiệm thu → Hồ sơ minh chứng | Kiểm ảnh AFTER, kết quả đo, lịch sử và version. Review ACCEPT hoặc SUPPLEMENT theo guard, rồi xác nhận cuối khi đủ điều kiện. | `POST /projects/{p}/repair-packages/{pkg}/items/{i}/tasks/{t}/attempts/reviews`; `POST /projects/{p}/repair-packages/{pkg}/items/{i}/final-confirmation`. Đọc lại `Confirmed` và kết quả nghiệp vụ. PM thực hiện cả review và xác nhận Fast Track. | Crew nếu cần bổ sung, hoặc người có thẩm quyền đóng đợt |
| Giám sát · Dự án → Hồ sơ đóng đợt | Mở hồ sơ đủ nghĩa vụ, xác nhận điều kiện đóng theo quyền dự án. Phân biệt xác nhận hạng mục và đóng vận hành dự án. | `POST /projects/{p}/lifecycle/operational-closures` khi guard cho phép. Đọc lại kết quả và các nghĩa vụ còn mở. | Chủ hồ sơ theo dõi bảo hành/lưu trữ |

Giữ nguyên lịch sử khi hủy, yêu cầu review hoặc hiệu chỉnh. Đường `normal-successors` có guard ngăn giao lại trực tiếp với hồ sơ đã FINISH hoặc nộp và cần intake review. PM có thể yêu cầu minh chứng bổ sung cho cùng lần thi công. [FIELD Web][field-web] · [Repair Web][repair-web] · [Lệnh vòng đời][repair-actions] · [Controller Crew/PM][be-repair] · [Luồng BE W06–W09][flows]

## Điều phối ngoại tuyến, dữ liệu và quản trị

| Ai và ở đâu | Thao tác và điều kiện | API, kết quả và bước tiếp |
| --- | --- | --- |
| PM/Giám sát · Thiết bị ngoại tuyến | Chọn thiết bị đăng ký, scope, artifact và tác vụ, chỉ cấp/thu hồi khi có quyền đang hiệu lực | `POST /projects/{p}/offline/packages/prepare`, `POST /projects/{p}/offline/grants`, lệnh `.../revoke`. Crew tải đúng gói và xem kết quả sync từng mục; giữ receipt gốc khi xử lý xung đột. |
| Người được phân quyền · Báo cáo KPI | Chọn dự án, nguồn và kỳ, yêu cầu dựng số liệu hoặc file xuất | `POST /projects/{p}/defect-statistics`, `POST /projects/{p}/exports`. Theo dõi job và mở manifest/content theo quyền nguồn; lưu hồ sơ đã nhận. |
| PM/Giám sát · AI/kiểm định | Chọn nguồn có quyền, PM tạo phiên kiểm định hoặc thực nghiệm khi đúng môi trường | `POST /projects/{p}/validation-runs` hoặc `.../ai-mock-runs`. Đọc run/results và ảnh bằng quyền nguồn; Giám sát xem đối soát mô hình. |
| Người được phân quyền · Lưu trữ/Cấu hình | Xem căn cứ lưu trữ và nghĩa vụ, chạy đánh giá hoặc thiết lập hold có lý do và phiên bản khi được phép | `POST /projects/{p}/retention/evaluations`, `PUT .../retention/files/{id}/basis`. Đọc đánh giá và bằng chứng kiểm toán; việc xóa orphan D1 hiện vô hiệu theo handoff. |
| Cả hai · Nhật ký, Thông báo, Hồ sơ | Mở đúng nguồn được cấp quyền, đánh dấu đã đọc, cập nhật thông tin phiên hiện tại | `POST /notifications/{id}/read` hoặc `.../read-batch`, `PUT /profile`. Đọc lại trạng thái cá nhân và mở chức năng liên quan trong workspace. |

[Điều phối ngoại tuyến][offline] · [Quyền export][export] · [Luồng BE W09–W10][flows]

## Đối chiếu phiên bản và việc cần theo dõi

Web Owner có 1 commit riêng, Web Khoa có 218 commit riêng và diff giữa hai cây gồm 390 file. Phần lớn thay đổi nằm ở trang PM, service/UI chung và test. Khoa nối phạm vi khảo sát song song và mốc lý trình, sửa bản đồ nhiệm vụ và hồ sơ ảnh AI, phân rõ giao lại/hủy FIELD, thu hẹp Fast Track theo nguồn hợp lệ và chỉnh hiển thị gói sửa chữa. Router vẫn dùng hai workspace. Có thể truy chi tiết khác biệt qua [so sánh hai mốc][comparison], [handover Web][khoa-guide] và các thay đổi [survey scope][scope-web], [task GPS][gps-web], [defect/repair UI][defect-web].

| Thay đổi BE tại SHA ghim | Đối chiếu Web và Mobile | Việc cần xác minh hoặc xử lý riêng |
| --- | --- | --- |
| `d029cd12` cô lập lỗi GPS theo video, kể cả hai video cùng dataset. Lần chuẩn bị/ghi thất bại dùng cooldown 30 giây; worker tiếp tục xét nguồn đủ điều kiện. Không đổi route công khai, DTO hoặc guard Mobile. | Handoff BE ghi 1.497 unit, 7 kiểm SQL tập trung và 12 startup test. Mobile vẫn submit dataset đã qua gate file và đọc trạng thái GPS/AI qua các nguồn hiện hành. [Recovery][gps-handoff] · [Isolation][gps-impl] | Xác minh SHA/worker trên Ubuntu trước khi đánh giá hiệu quả GPS. |
| `28859d51` dùng scope dự án/tuyến/loại khảo sát, cho phép song song khi không giao nhau, giới hạn 3.000 m cho nhiệm vụ và kế hoạch áp dụng. Giữ route, bổ sung mã 409/422 và metadata phạm vi. | Web Khoa đọc mã và hiện độ dài/đợt xung đột. Mobile nhận task được giao và nộp từng dataset như hiện hành. [Policy khảo sát][scope] · [Web xử lý phản hồi][scope-client] | Kiểm từng lượt lịch cũ và yêu cầu bổ sung có phạm vi vượt mốc. Bộ chọn Web hiện chủ yếu dùng một khoảng liên tục. |
| `292735cf` thêm `locationComparison` và thông báo PM ở mốc ≥100 m cho FIELD, Normal, Fast Track. So với điểm ghim khi giao, cảnh báo độc lập với review. FIELD `REJECT` lưu quyết định riêng và chuyển sang `SupplementRequired`. | Mobile đã có luồng bổ sung FIELD. Web tại SHA Khoa chỉ chấp nhận `CONFIRM`, `NO_DEFECT`, `SUPPLEMENT` trong journal của lệnh review. Chưa tìm thấy caller trình bày `locationComparison` tại mốc này. [DTO BE][dto-field] · [Quy tắc][location] · [Web review][field-review] | Bổ sung màn cảnh báo và đường `REJECT` trên Web. Quy trình giao lượt mới sau thi công sai vị trí còn cần xử lý intake phía BE. |
| `15d41a36` / `ca6bfc34` lưu lineage của phiên multipart terminal cho BEFORE/AFTER signed offline. `restartUploadId` giữ cùng `fileId`, có upload ID và storage key mới, giữ quyền/hạn admission; BE bật cấp mới bằng flag mặc định tắt. | Mobile `src/api/crewOfflineAdmission.ts:137,184–186` ghi bền ý định restart, `crewOfflineWorkflow.ts:149` kiểm 201, journal phần cũ được ràng buộc với upload ID cũ. Luồng video Drone dùng contract upload riêng. [Contract restart][restart] | Xác minh cờ runtime, test trường hợp terminal với fixture Crew trên thiết bị. |
| Thông tin kết nối, quyền, geometry và lifecycle chia sẻ IDs/guard của Backend. | PM/Giám sát dùng cookie Web, Operator/Crew/Reporter dùng access token Mobile. Hai client tương thích theo source ở các đường dẫn khảo sát, submission FIELD và repair attempt đã đối chiếu; bằng chứng runtime cần chạy theo cặp SHA và fixture. | Khi demo, kiểm receipt và trạng thái đọc lại ở cả hai client. Dùng đúng geometry version, ETag và nguồn đã ghim cho hồ sơ đang xử lý. |

[be]: https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff
[khoa]: https://github.com/khoa025ne/FE_Drone_Web/tree/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9
[owner]: https://github.com/tungnvse182691/FE_Drone_Web/tree/39f8ec87b46c5bc1cb57cdd693445879765c8f21
[mobile]: https://github.com/tungnvse182691/FE_Drone_Mobile/tree/a91042b2badbf55a5d463379a5e0d04002b12bfb
[router]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/App.tsx#L98-L221
[navigation]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/config/navigationCore.ts#L143
[web-auth]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/auth.ts#L103
[roles]: ../01_Product-and-Roles/02_Actor-Client-Permission-Matrix.md
[web-project]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/projectService.ts#L536-L583
[personnel]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/personnelService.ts#L367-L483
[geometry]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/geometrySubmissionService.ts#L58-L106
[be-geometry]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/RoadGuardSystem.API/Controllers/GeometryWorkflowController.cs#L23-L67
[survey-create]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/surveyCreateCommands.ts#L96-L115
[survey-actions]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/surveyActions.ts#L248-L358
[be-survey]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/RoadGuardSystem.API/Controllers/SurveyV2Controller.cs#L262-L343
[triage]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/triageService.ts#L573-L642
[flows]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/deploy/fe-handoff/FE-BUSINESS-FLOW-GUIDE.md
[field-web]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/fieldCreateCommands.ts#L79-L104
[repair-web]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/repairWorkflowService.ts#L190-L308
[repair-actions]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/repairItemActions.ts#L13-L40
[be-repair]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/RoadGuardSystem.API/Controllers/RepairExecutionController.cs#L16-L44
[offline]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/offlineCoordinationService.ts
[export]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/deploy/fe-handoff/EXPORT-AUTHORITY.md
[comparison]: https://github.com/khoa025ne/FE_Drone_Web/compare/39f8ec87b46c5bc1cb57cdd693445879765c8f21...717ce802fc313ac4e906f54b92b1d9fd2df8f0a9
[khoa-guide]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/ROADGUARD-BUSINESS-LOGIC-HANDOVER-TO-KHOA.md
[scope-web]: https://github.com/khoa025ne/FE_Drone_Web/commit/d95edba
[gps-web]: https://github.com/khoa025ne/FE_Drone_Web/commit/0ecf106
[defect-web]: https://github.com/khoa025ne/FE_Drone_Web/commit/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9
[gps-handoff]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/deploy/fe-handoff/GPS-WORKER-RECOVERY.md
[gps-impl]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/planning/development/GPS-WORKER-ISOLATION.md
[scope]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/planning/development/SURVEY-PARALLEL-SCOPES-AND-LENGTH.md
[scope-client]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/utils/surveyScope.ts#L33-L46
[dto-field]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/RoadGuardSystem.DTOs/Inspections/FieldInspectionWorkflowDtos.cs#L204-L232
[location]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/planning/development/FIELD-REPAIR-LOCATION-WARNINGS.md
[field-review]: https://github.com/khoa025ne/FE_Drone_Web/blob/717ce802fc313ac4e906f54b92b1d9fd2df8f0a9/src/api/services/fieldReviewCommands.ts#L12-L30
[restart]: https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff/planning/development/OFFLINE-MULTIPART-RESTART.md
