# Tối ưu mở chi tiết nhiệm vụ Crew · 13/12/2026

Triển khai và tự review trong FE Mobile. Mốc FE trước thay đổi là `c85bc9992893c012a4c2285c1f8eb9983f7bcb75`. Đối chiếu contract đọc với BE `d6bfe1626ce2ba1a934a32db5a8737c14b1506f0` tại `FieldInspectionWorkflowController`, `InspectionTasksController` và `RepairSafetyController`. Số đo Samsung trước thay đổi nằm ở [audit mở nhiệm vụ](CREW-TASK-OPEN-PERFORMANCE-AUDIT-20261213.md#6-số-đo-trên-samsung).

## 1. Ba nhóm thay đổi

| Nhóm | Kết quả |
| --- | --- |
| 1 · Đường mở | Route đủ ID dùng API-080 trực tiếp. Route có task ID nhưng thiếu project ID dùng inbox để tìm đúng một kết quả. Mount/focus detail dùng chung request đang chạy. Detail dựng từ response đã qua kiểm actor, assignment, phiên và strong ETag. Retain chạy theo lifecycle của màn. Offline panel đọc từ một cơ chế focus, có đọc lại khi nguồn liên quan đổi. |
| 2 · API | Overview NORMAL/FT dùng dữ liệu API-080 của lượt detail hiện hành. History xác minh từng dòng trong cùng bối cảnh và đọc lại một lần nếu có lịch sử. Safety đọc tối đa hai API-152 đồng thời, giữ API-080 đầu/cuối. Bản đồ, nội dung ảnh, facts và lịch sử chi tiết tiếp tục tải theo nhu cầu. Pending, UNKNOWN, Late Claim và signed recovery vẫn được kiểm trước khi mở quyền tương ứng. |
| 3 · Journal và Native Crypto | Chia sẻ kết quả đọc/decode trong một lượt kiểm tra cùng identity. Panel chuẩn bị dùng lại native probe cho lần xác minh editor bên trong nó. Giữ probe thật ở những lượt chuẩn bị, sử dụng hoặc xác minh dữ liệu offline cần kiểm tra key. Ghi trace phát triển cho đường mở. |

## 2. Số lượt GET theo source

Mỗi dòng giả định một lần mở online từ Trang chủ hoặc Công việc, có đủ ID, một trang inbox, một lần chạy mỗi panel, phản hồi hợp lệ, không retry, không pending field và không mở Late Claim. `h` là số dòng lịch sử, `m` là số measure. Các số dưới đây là số lượt gọi wrapper từ source, chưa có trace HTTP trên thiết bị để xác nhận.

| Đường mở | API-037 trước → sau | API-080 trước → sau | GET phụ |
| --- | ---: | ---: | --- |
| FIELD / MEASURE_ONLY | 1 → 0 | 1 → 1 | 0 ở ca cơ sở. |
| NORMAL thiếu repair context | 1 → 0 | 3 → 2 | 0. History dừng sau xác minh nếu thiếu context. |
| CONDITIONAL_FT thiếu repair context | 1 → 0 | 1 → 1 | 0. Khóa thao tác thi công. |
| NORMAL / CONDITIONAL_FT có repair context hợp lệ | 1 → 0 | `5 + h` → `4 + (h > 0 ? 1 : 0)` | 1 safety list và `m` API-152 giữ nguyên số, đọc API-152 theo lô hai. |
| Deep link chỉ có task ID hợp lệ | Theo số trang → Theo số trang | Theo mode | Giữ tìm project từ inbox, không suy dự án khi thiếu hoặc trùng kết quả. |
| ID sai hoặc project ID được cấp nhưng sai | Có thể 1 → 0 | 0 → 0 | Phản hồi route lỗi. |
| Thông báo | Theo mode | Cộng 1 API-080 preflight hợp lệ trước khi vào boundary | Giữ xác minh quyền theo notification. |
| `offline=1` | 0 → 0 | 0 → 0 ở đường hiển thị snapshot | Đọc nguồn đã lưu. Các thao tác refresh/sync chạy riêng. |

Nháp, trạng thái bổ sung và nhiệm vụ đã hoàn thành vẫn theo mode. Lệnh field đã lưu có thể cần thêm API-080 và API-094 để đối soát START. Signed readback và Late Claim có GET riêng khi phát hiện đủ bối cảnh. Retry transport và refresh phiên có thể làm số HTTP thực tế cao hơn. Wrapper đếm theo lần gọi logic.

## 3. Đường chờ trước và sau

- Trước đây, boundary dựng model và chờ xác minh offline, journal/native và giao dịch SQLite nếu nguồn đủ điều kiện rồi mới trả detail.
- Hiện tại, boundary trả detail ngay sau API-080 và xác minh. Tiêu đề, trạng thái, loại, hướng dẫn, hạn và dữ kiện vị trí có thể lên trong lượt render chính. Safety, history và offline chạy theo lifecycle riêng.
- Mốc `online-authority-ready` ghi sau xác minh. `first-detail-layout` ghi ở lần layout đầu của tiêu đề. `action-ready` quan sát gate của nút Crew trên detail. Mốc `full-panels-ready` chỉ xuất hiện khi các panel tự tải áp dụng cho lần mở đã trả trạng thái. CTA thi công vẫn có precondition riêng. Panel cần thao tác để mở và ca lỗi không nằm trong mốc hoàn tất tự động.

## 4. Journal, SQLite và Native Crypto

| Lượt đủ điều kiện | Journal scan / decode trước → sau | Capability probe trước → sau |
| --- | --- | --- |
| Một lần đọc snapshot offline có enrollment hợp lệ | 2/2 → 1/1 | 1 → 1 |
| Một lần kiểm tra panel có snapshot và editor hợp lệ | 3/3 → 1/1 | 2 → 1 |
| Hai inspection mount/focus ban đầu so với một lần focus, cùng điều kiện | 6/6 → 1/1 | 4 → 1 |
| Retain đủ điều kiện và tới transaction | 2/2 → 2/1 | 1 → 1 |

Ở retain, lần đọc thứ hai so byte raw của fence trong transaction. Nếu payload editor tương đương, kết thúc mà không ghi lại. Retain thay đổi nguồn, mutation journal liên quan, manual refresh hoặc refocus có thể tạo lượt inspection mới. Các số trên chưa cộng các tác vụ độc lập như field recovery, repair history và Late Claim. Trường hợp thiếu key, enrollment hoặc snapshot có thể dừng sớm.

Kết quả decode dùng trong phạm vi một lượt đọc, kiểm lại identity và revision khi đi qua các bước async. Giữ toàn partition để xác minh predecessor, session-confirm, revocation, nhận hồ sơ và lineage. Body gốc, checksum, canonical bytes đã ký, receipt và các hàng journal được giữ. Không có migration schema hoặc thay đổi cơ chế init SQLite.

## 5. Retain, quyền và Signed Offline

- Retain gắn signal focus, generation theo khóa editor của phiên/dự án/task, marker assignment-ended và journal fence. Kiểm actor/phiên/môi trường, project/task/assignment/version, snapshot ID và lineage. Kiểm lại trước ghi và trong transaction. Thay generation, revoke, journal thay đổi hoặc lỗi ghi làm bỏ lượt ghi. Version được kiểm bằng định danh khớp chính xác với snapshot. SQLite transaction bảo vệ ghi dở khi ứng dụng bị dừng.
- Mất mạng khi retain chưa commit chỉ mở được nguồn offline đã lưu và xác minh hợp lệ trước đó. Không có nguồn khớp thì panel chưa báo READY. Draft cũ vẫn ở lưu trữ. Rời màn và đổi phiên hủy quyền của lượt ghi đang chạy. Sau khi ghi thay đổi, panel kiểm lại nguồn lưu.
- Scope online kiểm ETag của task, định danh assignment và binding. Repair overview dùng đúng generation được boundary xác minh. Khi gửi lệnh vẫn lấy authority và itemVersion mới theo contract, giữ strong `If-Match` và idempotency. History xác minh từng dòng và receipt, cùng pin trước/sau khi có dữ liệu. Safety giữ ETag từng measure, actor, trách nhiệm, phiên bản hạng mục, warnings và acknowledgements.
- Giữ kiểm tra khóa thật cho chuẩn bị Signed Offline, ký và sync, recovery, handover và đọc dữ liệu legacy. Không đổi ECDSA, ECDH, AES-GCM, SQLCipher, SecureStore, receipt hoặc state machine. Kết quả fixture chạy ở Node kiểm logic, race và contract guard ở cấp FE. Native/key lifecycle và SQLite commit qua app kill cần nghiệm thu thiết bị.

## 6. Kiểm thử và checkpoint

| Hạng mục | Kết quả |
| --- | --- |
| Nhóm 1 · Đường mở và retain | `762f9c9673bdbbe44bde0ff41b3e83d4f69d40c4`. Kiểm route/identity, đọc fresh, mở nháp khi lỗi transport, lưu lại/reopen và loại lượt retain bị thay thế. |
| Nhóm 2 · Bootstrap, history, safety | `cec636baa0a8aac52ab03a204b92ffdc56a7c84c`. Kiểm reuse theo scope, hai lượt đọc cho history nhiều dòng, loại item version đã đổi và tối đa hai safety GET đang chạy. |
| Nhóm 3 · Journal, native probe và trace | Commit chứa worklog này. Targeted trên source cuối đạt, gồm `crew-offline-download`, `crew-offline-field`, `crew-offline-preparation`, `crew-ui-restore`, `crew-task-open-trace`, `c10bc-ui`, `t04`, `t05b`, `t06b` và `t06de`. Kiểm giữ body gốc, chỉ reuse trong cùng operation, loại lần đọc sau revocation đã ghi bền và trace chỉ chạy ở bản dev. |
| Targeted bổ sung trên source cuối | `91/91` pass với `crew-offline-preparation-ui`, `crew-safety-discovery`, `hardening-repair` và `t06a`. |
| Full regression | `3155/3155` pass, `0` fail, `0` skip. Node `v22.15.1`, Windows, 235 file test, `node --test --test-concurrency=4 --test-reporter=spec` với danh sách `tests/*.test.cjs` được mở rộng bằng PowerShell. Thời gian `252,67 s`. |
| Kiểm tra tĩnh | `npm run typecheck` và `git diff --check` đạt. Review logic và quét các dòng thay đổi về dữ liệu nhạy cảm trong trace. |

Mốc so sánh remote `origin/main` đã fetch trước checkpoint cuối. `main` ahead 3, behind 0 tại `cec636b`. Checkpoint nhóm 3 thêm một commit local. Các test Node, SQLite fixture và JVM/interop trong regression là bằng chứng logic và giao thức. Kiểm giao diện, native key lifecycle, mất mạng và dừng app giữa giao dịch trên Samsung còn chờ nghiệm thu thiết bị.

## 7. Samsung và cách nghiệm thu

Samsung Note20 `RF8N81002TD`, Android 13, `com.hoanghai.roadguard.dev`. ADB reverse 8081 và Metro đang hoạt động. Đã thử lại danh sách ở Trang chủ và mở tab Công việc trên Samsung, cả hai đều báo lỗi. Lượt bấm trực tiếp nút **Tải lại nhiệm vụ** ở tab Công việc vẫn hiện “Lỗi tải danh sách nhiệm vụ” và “Không tải được dữ liệu nhiệm vụ. Vui lòng thử lại.” Samsung phân giải được DNS của Ubuntu và nhận phản hồi ICMP. GET API-037 không kèm thông tin đăng nhập từ laptop trả 401. Phiên Crew trên điện thoại chưa có response HTTP đã thu được để xác định nguyên nhân. Metro CDP trả capture mạng rỗng.

**Android detail benchmark sau tối ưu · `NOT_RUN`.** Chưa mở được detail từ danh sách thật trong lần thử này. Chưa có số cold/warm, số GET thực, mốc action/panels trên bản sửa, cặp ảnh trước/sau hoặc nghiệm thu offline/native trên thiết bị. Audit trước đó có warm sample 0,90–1,41 giây trên lượt thử cuối, đo từ laptop qua ADB. Mốc đó chưa có số sau tối ưu cùng phương pháp để so sánh.

1. Dùng RoadGuard Dev Client và Metro đang chạy. Mở Trang chủ → thẻ nhiệm vụ Crew rồi lặp lại từ tab Công việc. Dùng cùng fixture, mạng và phiên. Thử thông báo và deep link riêng để nhận biết preflight hoặc API-037 tìm project.
2. Đọc log `[CrewTaskOpen]` theo `trace`. Ghi riêng lần mới và các lần mở lại. Đối chiếu mốc gửi API-080, validate, layout, gate action, full panels, journal đọc/decode, native capability và thời gian giao dịch SQLite. Khi cần số HTTP trên dây, lấy trace mạng hợp lệ và ghi retry riêng. Giữ log đã bỏ định danh, dữ liệu ảnh, URL ký và các dữ liệu nhạy cảm.
3. Trên fixture được duyệt, đối chiếu NORMAL/FT, FIELD/MEASURE_ONLY, trạng thái nhận việc/đang làm/bổ sung/hoàn thành, rồi thử refocus, snapshot/nháp, mất mạng và phục hồi. Sau lần mất mạng hoặc kill, kiểm lại dữ liệu đã commit, nháp còn nguyên và các CTA mở quyền đúng. Dùng fixture riêng đã duyệt khi cần thử mutation, revocation, key loss và `UNKNOWN_OUTCOME`.
