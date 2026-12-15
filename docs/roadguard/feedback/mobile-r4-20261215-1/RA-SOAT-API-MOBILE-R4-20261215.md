# Rà soát API Mobile R4 trước khi tích hợp thực tế

**Kết luận cho trưởng nhóm** — Có thể tiếp tục tích hợp từng phần. Cần xử lý bốn điểm ưu tiên trước khi nghiệm thu luồng hiện trường và nộp bù Drone. Chưa cần mở thêm API riêng cho từng thẻ giao diện.

Đối chiếu đủ 9 dòng trong `UI-R4-REVIEW-20261215/API-CAN-BO-SUNG.md`. Mã được đọc gồm cả thay đổi chưa commit trên BE `anh` ở `add85b31`, Mobile `anh-new` ở `e47aa1a` và bộ bàn giao ở `7cbe920c` có thư mục handoff chưa được Git theo dõi. Các đường dẫn mã bên dưới tính từ gốc repo tương ứng. Số dòng áp dụng cho bản đã đọc. Không đổi mã ứng dụng, DB, OpenAPI hoặc cấu hình server trong đợt rà soát này.

**Cập nhật sau rà soát** — Trưởng nhóm đã chốt tải đủ trước khi nhận, khóa bộ trước ngay khi xác nhận và chỉ chọn MP4 trên điện thoại. Phương án kỹ thuật M07 dưới đây là đề xuất. Các kết quả kiểm thử cuối tài liệu thuộc bản trước thay đổi.

## 1. Bốn việc cần sửa trước khi nghiệm thu

### P0-1 · BE và Mobile tải đủ gói trước khi nhận nhiệm vụ

**TARGET_CONFIRMED** — Crew chỉ nhận online sau khi toàn bộ gói đã được lưu và kiểm tra thành công. Áp dụng SURVEY, MEASURE, FIELD và NORMAL. Khi đang tải, nhiệm vụ vẫn là `OFFERED`, PM vẫn được đổi người theo quy tắc cũ. Chỉ sau khi BE xác nhận M03 mới được làm việc, kể cả offline.

**CURRENT_VERIFIED** — Hiện BE chỉ cho Crew đọc M05 và M06 khi đã nhận hoặc đã nộp. M03 mới tạo `snapshotId`, `timeAnchorId` và gắn thiết bị. Đảo thứ tự gọi trên Mobile sẽ bị từ chối. Xem `FieldInspectionWorkflowRepository.CrewRead.cs:25–35,61–72`, `CrewOffers.cs:67–93` và `CrewTasks.cs:262–271`.

**PROPOSED** — Mở bước chuẩn bị có xác thực cho đúng Crew đang được giao, không thêm trạng thái nhiệm vụ mới.

1. Mobile lấy M02, kiểm tra quyền và thiết bị. Khi Crew chọn chuẩn bị, BE trả dữ liệu cần tải cho đúng phân công, phiên bản, vòng và thiết bị. Có thể mở rộng M05 bằng một chế độ chuẩn bị riêng. Giữ chính sách đã ghim lúc giao. Chưa cấp quyền thi công hoặc mốc ký hiện trường.
2. Lưu gói vào vùng riêng gồm tuyến, chính sách, phạm vi, phương án nếu có và tất cả tệp bắt buộc. Tải M06 có xác thực. Hiện “Đang tải 8/10 ảnh”. Kiểm hash, lưu và đọc lại từng tệp. Mất mạng, thiếu dung lượng hoặc sai hash thì giữ tiến độ, chỉ tải lại phần thiếu. Nếu danh sách tệp hợp lệ rỗng thì chỉ kiểm dữ liệu gói. Chưa nhận việc thì không mở xem bằng chứng.
3. Khi đủ, mở nút “Nhận nhiệm vụ”. M03 gửi xác nhận chuẩn bị gắn với phiên bản gói và thiết bị. BE kiểm tra lại quyền, phân công, phiên bản và xác nhận đủ trong cùng giao dịch nhận. Chặn gọi thẳng M03 thiếu xác nhận. Mobile chịu trách nhiệm kiểm tra byte thực sự còn trên máy. Một cờ boolean do client tự khai không chứng minh điều đó.
4. M03 trả thông tin nhận và dữ liệu kích hoạt ngoại tuyến để ghép với gói đã tải. Nếu mất phản hồi, dùng M02 đối soát đúng phân công, khôi phục M05 khi cần, không nhận lần hai. Nếu đổi người trước M03, thu hồi quyền tải kể cả URL cũ, cách ly và loại bỏ bản chuẩn bị cũ trên máy khi phát hiện. Không dùng bản của A cho B. Nếu chỉ đổi phiên bản, tải lại phần thay đổi trước khi cho nhận.
5. Với gói đã nhận từ trước hoặc vòng NORMAL mới, dùng M05/M06 khôi phục hoặc tải vòng mới, không gọi M03 lần nữa. Không cho làm trên phiên bản cũ. Kiểm thử trường hợp PM đổi người đồng thời với nhận, hai thiết bị cùng nhận, mất mạng ở tệp cuối và ở phản hồi M03.

**Ca sát hạn cần kiểm tra** — Nếu hết hạn trong lúc tải, M03 hiện từ chối SURVEY, MEASURE và FIELD khi `EndsAt <= now`. BE có lệnh gia hạn cho nhiệm vụ chưa nhận đã quá hạn. Đề xuất báo rõ cho Crew và PM, sau gia hạn làm mới phiên bản, giữ tệp còn đúng hash và xác nhận lại trước M03. Không tự đổi Crew hoặc dùng thêm lượt chuyển. Tách ca này khỏi đồng bộ trễ sau khi đã nhận. Xem `CrewOffers.cs:82–87,103–118`, `CrewTasksController.cs:55–57`.

**Hiện tượng có thể gặp** — Crew đã nhận nhiệm vụ, nhưng màn chuẩn bị ngoại tuyến cứ báo thiếu ảnh. Chỉ xảy ra trên nhánh cần tải tệp tham chiếu. Nhiệm vụ không có tệp có thể qua bước này.

- **BE hiện tại** trả `contentUrl` dạng đường dẫn API có `proof` hạn 10 phút. GET nội dung vẫn xác thực, ràng buộc người dùng, dự án, nhiệm vụ và tệp. BE kiểm tra lại quyền, thiết bị và tệp được phép đọc. Đây là hai lần gọi.
- **Mobile hiện tại** gọi API có xác thực để lấy thông tin M06, sau đó dùng `fetch(contentUrl)` trực tiếp. Thử hàm thật với hàm tải giả cho thấy đường dẫn tương đối được giữ nguyên, không có header Authorization. Lỗi tải đi vào danh sách tệp thiếu. Chưa đo mã HTTP trên Android.
- **Mobile sửa** bằng cách phân giải đường dẫn từ gốc máy chủ API đã cấu hình, giữ nguyên query và chỉ gửi Bearer đến đúng máy chủ API tin cậy. Tránh lặp `/api/v1`. Dùng cơ chế làm mới phiên hiện có, nhận byte nhị phân, kiểm SHA-256 và lưu riêng theo tài khoản, phân công, vòng. Hết hạn thì xin lại M06 một lần. Nếu đã mất quyền thì dừng. Không log proof, không mở ảnh sớm trước nhận việc.
- **Kiểm thử** với tệp thật trên thiết bị, gồm tải đủ rồi bật chế độ máy bay, proof hết hạn, sai tài khoản, sai hash, phiên hết hạn. Không báo sẵn sàng khi còn tệp thiếu.

Nguồn BE `RoadGuardSystem.API/Controllers/CrewTasksController.cs:17,65–99`, `FieldInspectionWorkflowRepository.CrewRead.cs:61–79`. Mobile `src/components/crew/CrewR4TaskWorkflowPanel.tsx:185,748`, `src/api/crewTaskR4BundleStore.ts:695–721,762`, `src/api/client.ts:164,413`. Bộ test `tests/crew-r4-bundle-p104.test.cjs:153` dùng URL tuyệt đối giả.

### P0-2 · Mobile khóa bộ ảnh trước sửa đúng lúc

**Quy tắc đã chốt** — Mỗi lỗi, mỗi lần làm và mỗi vòng cần 3–5 ảnh trước đã ký, lưu thành công trên máy. Đủ 3 ảnh mới bật “Xác nhận ảnh trước sửa”. Trước khi xác nhận được chụp đến 5 ảnh hoặc thay ảnh mờ. Sau xác nhận khóa ngay cả bộ, cấm thêm, xóa, thay hoặc đổi thứ tự dù chưa thi công. Chỉ sau xác nhận mới được chuyển sang sửa và mở bước chụp 3–5 ảnh sau khi làm xong. Làm ngoại tuyến được sau khi đã nhận online. Xem [quy tắc hồ sơ và ảnh đã khóa](00-DOC-TRUOC-MOBILE-R4.md).

- **Đã thấy trong mã** ở NORMAL, nút thêm ảnh sau có thể mở chỉ vì đã chọn dòng sửa. Điều kiện bật chưa kiểm tra bộ trước. Trước lúc nộp vẫn có thể bỏ ảnh trước khi đã có ảnh sau. Lớp lưu ảnh giới hạn 5 theo pha nhưng chưa chặn chuyển pha sớm. Mobile kiểm tra số lượng và thứ tự khi nộp, BE cũng kiểm tra. Nếu đã thi công, lúc đó có thể quá muộn để phục hồi bộ trước.
- **Fast Track** đã có bước đánh giá từ bộ trước và chính sách. Cần giữ điều kiện này, lưu bền vững việc bắt đầu và khóa bộ trước sau khi chuyển bước. Dùng lại ảnh vừa đo đúng lần đi. Không cho bật/tắt Fast Track làm đổi ý nghĩa GPS của bộ sau đã chụp.
- **Mobile sửa** tại cả giao diện và lớp lưu. Chỉ mở sửa khi đủ ảnh hợp lệ, tệp và chữ ký đọc lại được. Ngay khi xác nhận bộ trước, khóa mã ảnh trước, thứ tự, lỗi, phân công và vòng kể cả sau khởi động lại. NORMAL giữ GPS ảnh sau, cảnh báo trên 60 m đến 120 m, chặn nộp trên 120 m. Fast Track không gửi GPS ảnh sau. Giữ mốc giờ ảnh cuối mỗi bộ đã ký cho Fast Track. Không tạo ảnh trước hồi tố.
- **Điểm dễ bỏ sót** — `crewR4WorkDraft.ts:195–198` lưu bản nháp trước khi tìm hoặc tạo bản ghi đã ký. Nếu ứng dụng tắt giữa hai bước, không đếm ảnh chỉ dựa vào số dòng. Kiểm lại tệp và bản ghi ký trước khi cho xác nhận. Ghi bộ đã khóa vào cùng bản nháp trước khi chuyển màn. Nếu ghi thất bại, giữ nguyên bước trước sửa. BE hiện kiểm tra ảnh và thứ tự thời gian, chưa có bằng chứng độc lập về thao tác bấm xác nhận trên máy.
- **Kiểm thử** với 0, 2, 3, 5 và 6 ảnh, ảnh trùng, chữ ký lỗi, khởi động lại giữa hai pha, mất mạng, cố xóa ảnh trước sau khi bắt đầu. Phiếu xác minh hiện trạng không thay thế ảnh trước.

Nguồn Mobile `src/components/crew/CrewR4TaskWorkflowPanel.tsx:377–390,446–496,862–931`, `src/api/crewR4WorkDraft.ts:149–198`, `src/hooks/useCrewR4TaskFlow.ts:1230–1241`. BE `FieldInspectionWorkflowRepository.CrewSync.cs:153–189`, `CrewResultRules.cs:35–67`.

### P0-3 · Mobile thoát vòng lặp gửi lại M07

**Ví dụ** — Lô A trả `RETRY` do tệp chưa sẵn sàng. Lô B cũng trả `RETRY`. Sau đó tệp sẵn sàng, Crew bấm gửi lại. Bản nháp vẫn giữ hai mã A và B. M08 tìm thấy cả hai biên nhận cũ. BE cũng trả lại kết quả đã lưu khi gặp cùng mã lô và cùng dữ liệu. Dòng có thể chờ mãi dù tệp đã sẵn sàng. Đã tái hiện bằng hàm Mobile thật với phản hồi mô phỏng, chưa chạy trên điện thoại.

**PROPOSED · Dùng lại bản nháp SQLite theo từng kết quả.** UI đang gửi từng dòng, chỉ cần lưu lần gửi hiện tại và biên nhận của dòng ngay trong `local_draft`. Không cần màn hàng đợi hay dịch vụ gửi mới. Đối soát cả các bản nháp đang gửi khi mở lại, trước khi lọc dòng đã xong khỏi giao diện. Với bản nháp cũ, tra cả A và B. Ưu tiên biên nhận `ACCEPTED` khi `clientResultId` khớp và `resultId` nằm trong `receivedIds` của đúng vòng. Không suy diễn kết quả theo thứ tự GUID. Một lỗi giữ nguyên `clientResultId` trong cùng lần nộp lại. Trước mỗi lần gửi, Mobile lưu bền vững lô đang gửi, khóa, nội dung, phạm vi và các dòng của lô. Chỉ một tiến trình gửi cùng một dòng. Đọc từng biên nhận dù M07 trả HTTP 200. Dùng M08 để khôi phục sau mất mạng hoặc khởi động lại.

**Trình tự tối thiểu** — Lần đầu, xác minh và upload từng tệp rồi lưu chính xác nội dung M07 cuối cùng có `fileId`, các mốc giờ và số đo đã tính, cùng khóa gửi trước khi gọi mạng. Khi mở lại, nếu đã có lần gửi, đọc M08 trước mọi thao tác đọc, ký hay tải lại ảnh. Nếu M08 không truy cập được, giữ chờ. Nếu chưa gửi M07 vì upload dở, tiếp tục đúng phiên tải. Không tạo lại nội dung M07 từ giao diện đang hiển thị. Khi nhận biên nhận hợp lệ, lưu kết quả từng dòng trước bước chốt chuyến. Nếu M09/M10 mất phản hồi, đối soát trạng thái chốt và chỉ phục hồi lệnh chốt còn thiếu, giữ khóa và nội dung khi phát lại cùng lệnh. Không gửi lại ảnh hoặc M07 đã được nhận.

**Ví dụ cho API nhiều dòng** — A gửi D1, D2, D3. D1 được nhận, D2 cần thử lại, D3 bị từ chối. Lưu kết quả D1 và lý do D3. Khi tệp D2 đã sẵn sàng, chỉ gửi D2 trong B. Nếu B lại trả `RETRY`, chờ kiểm tra nguồn rồi dùng C khi điều kiện đã thay đổi. Nếu C mất phản hồi, tra C qua M08 rồi mới quyết định phát lại chính C. Không quay về A hoặc tạo D khi chưa biết kết quả C. Mobile tự xử lý và hiển thị tiến độ từng lỗi, Crew không nhập lại số đo hay chụp lại bộ đã khóa.

| Kết quả | Mobile cần làm | Điều kiện dừng |
|---|---|---|
| Chưa biết kết quả do mất mạng | Tra M08 đúng phân công, vòng và mã lô. Nếu chưa xác định, thử lại nguyên yêu cầu với cùng khóa. | Không sinh lô mới chỉ vì timeout. |
| Đã có `RETRY` | Kiểm tra nguyên nhân. Khi có thể thử tiếp, lưu mã lô và khóa mới cho lần thử kế tiếp, chỉ gồm dòng cần thử, giữ `clientResultId` và bằng chứng gốc. | Nếu tệp đã xác minh mà vẫn lỗi, dừng tự thử và đối soát liên kết nguồn. |
| Đã có `REJECTED` | Hiện lý do theo dòng, giữ bản đã gửi chỉ đọc, đối soát M08. Chỉ tạo lần nộp mới sau khi khắc phục hợp lệ. | Không dùng nút gửi lại vô hạn. Không xóa ảnh gốc hoặc tự chốt dòng. |
| Đã có `ACCEPTED` | Đối chiếu `resultId`, giữ kết quả và xử lý các dòng còn lại. | Không nộp lại dòng đã nhận, không biến chuyến có lỗi thành chuyến 0 lỗi. |

**Phân loại tại BE** — `crewR4EvidenceUpload.ts:135–148` đã chờ `VERIFIED` và đối chiếu metadata trước M07. Tuy nhiên `CrewSync.cs:157–159,226–254` và `CrewTaskCaptures.cs:134–168` trả chung `RETRY/file_not_ready` cho tệp chưa sẵn sàng và các lỗi mà việc chờ thêm không giải quyết được như sai pha, sai nguồn ảnh, lệch giờ ký hoặc Fast Track gửi GPS ảnh sau. Đề xuất chỉ trả RETRY khi có thể phục hồi, trả REJECTED kèm lý do an toàn khi xác định dữ liệu sai. Không tiết lộ tệp thuộc ai. Khi chưa phân loại được, đối soát nguồn và dừng tự gửi nếu tiếp tục lỗi. Không phát lô mới liên tục. Mỗi lần thử phải xử lý đủ cả ba loại biên nhận, kể cả lô B, C và các lô sau.

**Điều kiện kết thúc** — Dòng đã nhận được lưu ngay dù cùng lô còn lỗi. Có thể xử lý các lỗi khác độc lập. Khi M08 vẫn báo thiếu dòng bắt buộc thì chưa cho M09/M10 chốt. Với NORMAL, chỉ gửi `requiredResultIds` đúng vòng vào M10. Khi lỗi tạm lặp lại mà nguồn không thay đổi, ngừng gửi liên tục và hiện “Chờ kiểm tra tệp” kèm lý do. Không làm mới mã lô liên tục chỉ vì có mạng.

**Ngoại lệ còn mở** — Nếu đã sửa và tệp trước gốc thực sự mất, M07 chưa nhận dòng thì M10 vẫn thiếu kết quả. Chưa có quy tắc cho phép bỏ qua. Đề xuất dừng với thông báo rõ và chuyển trưởng nhóm xử lý ngoại lệ, không mở chức năng thay bộ trước bằng ảnh hiện trạng.

**Kiểm tra bổ sung bằng mô phỏng** — Gọi ba hàm thực tế `syncAndSubmitCrewTaskR4`, `submitBatchAndInspectReceiptsR4`, `buildRetryBatchFromReceipts` với M07, M08 và bộ đọc ảnh giả lập. Các kết quả dưới đây mô tả bản hiện tại.

| Ca | Kết quả quan sát | Kỳ vọng sau sửa |
|---|---|---|
| A và B cùng RETRY, sau đó tệp sẵn sàng | Hai lần mở lại đều xử lý ảnh, đọc A và B rồi trả `crew_results_pending`. Không gửi C. | Khi đã giải quyết nguyên nhân, chỉ gửi dòng chờ trong C, giữ mã kết quả và ảnh. |
| M07 đã nhận nhưng mất phản hồi ngay trong cùng phiên | M08 tìm thấy A và hàm trả thành công. | Giữ nguyên hành vi này. |
| M08 có biên nhận ACCEPTED, mở lại khi tệp cục bộ không đọc được | Hàm dừng ở ảnh đầu, chưa gọi M08. | Khôi phục biên nhận trước, không đòi chụp lại. |
| A trả RETRY, B trả REJECTED với `gps_invalid` | Hàm trả `crew_results_pending`, mất lý do cụ thể ở tầng gọi. | Hiện đúng lý do, dừng tự thử, bảo toàn hồ sơ đã khóa. |

Nguồn BE `FieldInspectionWorkflowRepository.CrewSync.cs:53–103`. Mobile `src/hooks/useCrewR4TaskFlow.ts:550–598,786–806,1262–1289`, `src/api/crewR4WorkDraft.ts:36`, `src/components/crew/CrewR4TaskWorkflowPanel.tsx:972`.

### P0-4 · Operator chỉ chọn video MP4 trên điện thoại

**TARGET_CONFIRMED** — Nộp lần đầu, thay clip và quay bù đều dùng MP4 có sẵn trên điện thoại. Không có thao tác chọn SRT/GPS riêng. Hệ thống tự trích xuất dữ liệu nhúng. Clip thiếu dữ liệu GPS hợp lệ không được tính là đủ độ phủ.

**CURRENT_VERIFIED** — Khi không có tệp rời, `DroneClipGpsCoordinator.cs:98–113` đã gọi bộ trích xuất và đánh giá GPS nhúng. BE vẫn nhận tệp rời và có thể tạo `REPLACE_TELEMETRY`. Mobile vẫn cho chọn SRT. Thử hàm chọn thao tác với cấu trúc BE cho thấy `REPLACE_VIDEO` bị ẩn khi clip ở trạng thái `SUPPLEMENT_REQUIRED`. Ca nộp mới và chặng con không có clip vẫn hiện thao tác.

**Giới hạn nguồn MP4** — `DroneClipGps.cs:16–51` xử lý luồng phụ đề nhúng được hỗ trợ. Cần thử MP4 gốc từ đúng mẫu drone và chế độ quay thực tế trước khi nghiệm thu. Nếu máy chỉ tạo SRT rời, chọn lại cùng loại MP4 sẽ không khắc phục được. Kiểm tra cấu hình quay hoặc thiết bị phù hợp trước khi yêu cầu bay lại. BE có chặn thay nguồn đã công bố khung hình AI ở `DroneMissionRepository.Clips.cs:133–143`. Không mở nút thay cho mọi clip lỗi khi chưa có yêu cầu hợp lệ.

**PROPOSED · Trình tự triển khai**

1. BE điều chỉnh W34 cho các trường hợp cần thay nguồn thành `REPLACE_VIDEO`. Giữ nguyên lý do để Operator biết cần chọn bản gốc khác có GPS. Chuẩn hóa yêu cầu thay SRT cũ còn mở thành thay MP4 khi đọc và khi nộp, giữ nguyên ID clip cần thay và lịch sử. Không tạo song song hai yêu cầu.
2. Mobile chỉ mở bộ chọn tệp MP4 trên máy, giữ nguyên tệp gốc, không nén hoặc chuyển mã làm mất dữ liệu nhúng. Bỏ mục tải GPS riêng. M25 dùng `SURVEY_VIDEO` và `video/mp4` theo `uploadTargetId` của M16. BE từ chối upload `TELEMETRY` mới cho đích nhiệm vụ B6 và từ chối M18 có ID tệp rời. Kiểm tra định dạng thực tế, không chỉ dựa vào tên tệp. Không thay đổi đích upload khác.
3. Sau khi tệp được xác minh, M18 gửi `videoFileId` mới và `geometryVersion`. Khi thay, thêm `replacesClipId` khớp yêu cầu đang mở của đúng `legId`. Cho phép `SUPPLEMENT_REQUIRED` khi đủ điều kiện này. Quay bù dùng `legId` con, giữ nguyên clip cha. Giữ ETag và khóa chống gửi trùng. Mất phản hồi thì đối soát hoặc phát lại nguyên lệnh. Không cần ID video cũ để chọn SRT.
4. Sau 202, đọc M19. Nếu MP4 thiếu GPS nhúng, báo “Video không có GPS hợp lệ. Vui lòng chọn MP4 gốc khác có GPS hoặc quay lại chặng này.” Thao tác thay chỉ mở theo yêu cầu PM. Lỗi xử lý hệ thống được phân loại riêng, không bắt Operator quay lại vì worker tạm lỗi. M19 xác nhận hoàn tất độ phủ.
5. Kiểm thử MP4 có GPS, MP4 thiếu GPS, tệp đổi đuôi, SRT rời, yêu cầu cũ, clip thay trùng nội dung, sai chặng, mất phản hồi và quay bù chặng con. Kiểm cả UI, M25, M18 và worker.

Nguồn BE `DroneMissionRepository.Coverage.cs:18,39–62,88–94`, `DroneMissionRepository.Clips.cs:26–42,107–151`, `DroneMissionDtos.cs:32–37`. Mobile `src/api/droneB6LegUpload.ts:6–41`, `src/api/droneB6Api.ts:77,251,388`, `app/(drone)/request-detail.tsx:891`, `app/(drone)/upload.tsx:458–466,512`.

## 2. Ba điểm cần chỉnh khi ghép luồng

| Mục | Rủi ro đã thấy trong mã | Việc cần giao và ca kiểm tra |
|---|---|---|
| FIELD, M05/M08/M09 | M05 có điểm. M08 hiện tính `pendingVerificationTargetIds` từ vòng NORMAL, FIELD nhận mảng rỗng dù còn điểm. M09 vẫn kiểm từng điểm. Mobile đếm số kết quả, chỉ lọc điểm còn thiếu cho NORMAL và không có nút chốt riêng cho FIELD. | BE tính danh sách `pointId` còn thiếu từ mục tiêu FIELD trừ các kết quả khớp `verificationTargetId`. Mobile dùng danh sách này sau khi BE hỗ trợ, giữ tương thích bản cũ, cho thử lại bước kết thúc sau đối soát. Thử P1, P2, nộp P1, đóng mở app, chỉ còn P2. Mất phản hồi M09 phải phục hồi không chụp lại. |
| M32/M17/M16 | Một lần tải mặc định chỉ lấy 25 máy. Màn B6 bỏ qua `nextCursor`, lỗi tải thành danh sách rỗng. BE ưu tiên model nên hai máy có thể cùng nhãn. Khi đã nhận, M32 không còn trả danh sách và M16 chưa trả tên máy đã chọn. | Mobile thêm tải tiếp, tách lỗi và danh sách rỗng. BE trả nhãn phân biệt được, ví dụ model kèm mã tài sản ngắn, giữ `droneId` làm khóa. Đề xuất M16 trả máy đã chọn. Thử chọn máy 26, hai máy cùng model, mở lại sau nhận. |
| M15/M19 và xử lý nền | M15 thể hiện phản hồi nhận chuyến. Clip `PASSED` vẫn có thể thiếu khoảng hoặc đang chờ xác nhận bề rộng. UI đang dùng nhãn “Đạt độ phủ” cho clip PASSED. Worker GPS chỉ được đăng ký khi bật cấu hình. | Mobile dùng “Clip đã qua kiểm tra” cho trạng thái clip và chỉ kết luận đủ tuyến khi M19 xác nhận `complete=true`. Nếu dữ liệu mâu thuẫn thì tải lại. Kiểm tra môi trường tích hợp có worker hoạt động, đọc được tệp, có công cụ xử lý video và thư mục tạm. Thử một clip thật từ 202 đến kết quả, khoảng thiếu, chờ PM, lệnh bổ sung và lỗi hệ thống. |

Nguồn FIELD ở `FieldInspectionWorkflowRepository.CrewOffers.cs:18–20`, `FieldInspectionWorkflowRepository.CrewFinish.cs:18–36,80–91`, `useCrewR4TaskFlow.ts:804–833,1141`, `CrewR4TaskWorkflowPanel.tsx:254–255,1001`. Nguồn Drone ở `DroneMissionRepository.cs:99–116,139–154`, `DroneMissionRepository.Coverage.cs:23–43`, `AiRealWorkerExtensions.cs:16–24`, `src/api/droneB6Api.ts:264–285`, `app/(drone)/request-detail.tsx:82,187–193,572–615`.

## 3. Trả lời đủ 9 đề xuất trong file Mobile

| # | Đề xuất | Phương án gọn để giao việc |
|---|---|---|
| 1 | Thẻ Crew M01/M02 | **Mobile làm ngay** ánh xạ `assignedAt`, bỏ mặc định `batch_size=1` khi chưa biết. Cả hai API có `packageId` trong mã dùng chung. BE ưu tiên nhãn tuyến và số lỗi ở danh sách, tách số điểm FIELD. Với SURVEY chưa biết số lỗi, trả null hoặc ẩn. Với NORMAL đếm lỗi theo vòng, không đếm ảnh hay cộng lại vòng cũ. Có thể tạo tiêu đề từ loại việc. Chỉ trả lý trình nếu có phạm vi thật, không lấy hai điểm xa nhất để khẳng định được giao cả khoảng. Tránh gọi M02 trên từng thẻ. |
| 2 | Ảnh thẻ Crew | **Hoãn API ảnh mới**. Sửa tải M06 trước. Trước nhận dùng biểu tượng, sau nhận có thể dùng bản tham chiếu trong bộ đã lưu đúng quyền. Khi cần tối ưu mới xem xét thumbnail riêng. |
| 3 | Tên, mã và hạn Drone | **BE có thể bổ sung theo nguồn thật**. Tên dự án và máy đã chọn có nguồn. Schema tuyến đang rà không có tên tuyến riêng. Không lấy tên đoạn đầu đặt cho cả tuyến. W32 và bảng nhiệm vụ chưa có `dueAt`. Nếu cần hạn, đề xuất PM nhập tùy chọn khi lập chuyến, cập nhật Web, DTO, DB và cả M15/M16. Không tự gửi trường lạ vào W32 hiện tại. |
| 4 | Tổng hợp độ phủ | **Ưu tiên trạng thái chính xác**. Đề xuất thêm `hasOpenSupplement` và `coverageSummary.complete` ở M15 cùng cách tính với M19. Nếu cần x/y thì thống nhất đếm chặng gốc theo khoảng và dải, chặng con bù cho chặng gốc. Không tính clip thay thế là chặng mới. Khi chưa có nguồn, hiện tổng chặng, tra M19 ở chi tiết. |
| 5 | Mã Reporter, địa danh | **Tùy chọn**. Dùng mô tả và thời điểm hiện có. Nếu thêm mã phải ổn định theo reportId, tránh dùng `publicRef` của từng mục. Một phản ánh một lỗi, bấm thêm lỗi tạo reportId khác. Bổ sung giữ nguyên mã, theo phiên bản. Không đưa địa chỉ nội bộ sang Reporter. |
| 6 | Ảnh Reporter | **Đã có** GET danh sách và tải riêng qua `/api/v1/reports/{reportId}/evidence/{evidenceId}/download`. Dùng xác thực, kiểm phiên bản, tách bộ nhớ theo tài khoản. Chỉ thêm thumbnail nếu đo được nhu cầu. Cần thử bộ nhớ Expo thật và chuyển tài khoản. |
| 7 | Avatar | **Tách tính năng**. Hồ sơ dùng `/me` và `/me/phone-number`. Chưa có vòng đời avatar. Dùng chữ cái trước, không cần chặn tích hợp. |
| 8 | Phân biệt drone | **Đưa lên ưu tiên cao** vì có thể chọn nhầm hoặc thiếu máy. Thực hiện theo M32 ở mục 2, không cần thêm endpoint danh sách. |
| 9 | Thống kê, lọc | **Phân biệt danh sách và lịch sử**. M01 chỉ trả OFFERED, ACCEPTED, SUBMITTED. Tải đủ trang vẫn không suy ra tổng đã hoàn thành. Nếu chỉ đếm phần đã tải phải ghi rõ. KPI lịch sử cần nguồn khác với phạm vi, quyền, ngày, múi giờ và bộ lọc thống nhất. |

Nguồn BE `FieldInspectionWorkflowRepository.CrewTasks.cs:273–280`, `FieldInspectionWorkflowRepository.CrewRead.cs:82–84,142–175`, `planning/development/RC4-BE-B2.routes.sql:11–22`, `RC4-BE-B6.schema.sql:42–60`, `DroneMissionDtos.cs:5–11`, `ReportsController.cs:25,49,97`. Mobile `src/hooks/useCrewR4TaskFlow.ts:123–162`, `src/api/reporterApi.ts:188–231,266,323,514`, `src/api/profileApi.ts:135–177`.

## 4. Phần hợp đồng và cách nghiệm thu

- Bản OpenAPI đã đối chiếu trùng với `docs/roadguard/r4/MOBILE/openapi.yaml` của FE. Xem [chỉ mục 33 đường dẫn trong checklist](MOBILE-R4-CHECKLIST.yaml). File này không bao quát toàn bộ API dùng trong app. Cần dẫn chiếu GET danh sách Reporter, GET tải ảnh riêng, GET/PATCH hồ sơ và số điện thoại, cùng GET nội dung trả từ M06. Giữ nguyên các operationId hiện hành.
- BE M05 đã trả `observationMax`, `measurementMax`, `repairBeforeMax`, `repairAfterMax` bằng 5. Cả hai schema và kiểu `CrewR4PhotoRules` chưa khai báo bốn trường. Chỉ mục Markdown đã ghi nhận trường Max. Cần đồng bộ kiểu dữ liệu và hướng dẫn xử lý REJECTED trong repo FE. Đối chiếu `FieldInspectionWorkflowRepository.CrewRead.cs:56–58` và `src/api/crewTaskR4Api.ts:217–224`.
- Sau khi chốt thay đổi, cập nhật ví dụ M16/M19 có yêu cầu thay MP4 do thiếu GPS, chặng con, ca FIELD còn một điểm, M07 RETRY hai lần và REJECTED. Đồng bộ OpenAPI, UI flow, mẫu kiểm thử và adapter. Không tự nâng nhãn `MOCK_ONLY_B6` trong bộ giao FE thành đã nghiệm thu server.

### Bằng chứng và giới hạn

| Mức | Kết quả |
|---|---|
| BE cục bộ | 29/29 kiểm thử API và worker, thêm 6/6 kiểm thử danh tính, hồ sơ. Có SQL cô lập và ca tải ảnh Crew qua MinIO dùng container tạm. Lần thử MinIO đầu thiếu biến môi trường. Đã chạy lại thành công với image CI local được dự án chỉ định. Không cộng các lượt chạy trùng. |
| Mobile cục bộ | `npm run typecheck` đạt. 141/141 ca trong 13 tệp Node về Crew, Drone, Reporter và hồ sơ. Hai phép thử riêng gọi hàm thật với dữ liệu mô phỏng đã chỉ ra điểm lệch M06 và thay clip. Không tính hai phép thử này là E2E. |
| Tự rà soát | Lượt 1 đối chiếu 9 dòng với DTO, truy vấn, quyền và màn sử dụng. Lượt 2 kiểm tra nhánh gửi lại, trạng thái, thao tác chụp, dữ liệu mẫu và nguồn đếm. Chưa có phản biện độc lập. |
| Chưa xác minh | Chưa chạy Android thật với máy chủ triển khai, camera, GPS, ký ngoại tuyến, bộ nhớ mã hóa và xử lý video thực tế. Chưa xác nhận cấu hình worker trên server. |

**Rà lại sau phản hồi** — Chạy lại 8 tệp kiểm thử Crew và Drone, đạt 80/80 ca có sẵn, không cộng dồn với lượt trước. Bốn ca M07 mô phỏng ở trên được kiểm tra riêng. Lượt 1 kiểm tra luồng hoạt động và khôi phục. Lượt 2 đối chiếu cách BE lưu biên nhận, kiểm nguồn ảnh và điều kiện chốt. Kết quả này chưa chứng minh các đề xuất đã được triển khai.

**Thứ tự nghiệm thu** — Crew tải đủ gói và ảnh, bấm “Nhận nhiệm vụ” khi online, làm ngoại tuyến rồi mở lại, đồng bộ và phục hồi lỗi. Tiếp theo thử FIELD nhiều điểm và NORMAL nhiều dòng qua vòng làm lại. Operator chọn máy trang hai, nộp clip, PM yêu cầu thay MP4 hoặc bay bù, kiểm tra M19. Cuối cùng Reporter thử tải ảnh riêng, bổ sung cùng mã và đăng nhập tài khoản khác. Chỉ ghi nhận đạt khi có bằng chứng từ app và BE cùng môi trường.
