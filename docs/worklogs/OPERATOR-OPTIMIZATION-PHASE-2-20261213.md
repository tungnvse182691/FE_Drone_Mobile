# Drone Operator · Tối ưu và audit giai đoạn 2 · 13/12/2026

## Phạm vi và kết quả triển khai

- **FE** · So sánh checkpoint `3b9b9692b70cbc0f422ac3c9562ba42447417da8` với checkpoint local `b567ed0af3a750aa6d108cc06a9880d6f5c7a527` bằng `git diff 3b9b969..b567ed0`. Các dòng FE trong báo cáo dùng checkpoint triển khai.
- **BE** · Đã fetch và đối chiếu SHA audit `d029cd120fa5cd2c98e6b5a1c1cccd05c277ceff` với upstream `origin/develop` tại `325d4092046e8ae1c5e4d9b48708e815edd3af79`. Diff ở upload, file access, survey task/dataset và handoff dataset rỗng. Dẫn dòng BE ở SHA upstream. [GitHub Backend](https://github.com/HoangAnhVu2207/RoadGuardSystem/tree/325d4092046e8ae1c5e4d9b48708e815edd3af79)
- **Báo cáo gốc** · Các kết luận về contract và quyền dựa trên báo cáo ngày 12/12 và phần source kiểm lại bên dưới. [Audit phạm vi ngày 12/12](OPERATOR-CONTRACT-SCOPE-AUDIT-20261212.md)

| Nhóm 1 | Trước | Sau |
|---|---|---|
| Chờ BE xác minh | Màn upload gọi lại orchestrator mỗi giây, tối đa 20 lượt, mỗi lượt lại GET task và mở journal. | Một lượt xử lý, tối đa 11 GET theo cùng `uploadId`, với khoảng nghỉ 0, 1, 2, 4 rồi 8 giây. Tổng khoảng nghỉ tối đa 63 giây, cộng thời gian HTTP. `VERIFY_PENDING` giữ trong journal để lần bấm sau dùng lại. |
| Khôi phục Complete | Đọc phiên rồi dùng lệnh đã lưu nếu còn cần replay. | `VERIFY_PENDING` và `VERIFIED` đi thẳng vào đọc phiên, đối chiếu ID, trạng thái và metadata. `COMPLETE_UNKNOWN` đọc phiên trước, chỉ replay Complete đúng body, key và version cũ nếu BE vẫn báo `UPLOADING`. `VERIFYING` hoặc `VERIFIED` chuyển thẳng sang xác minh. |
| Băm file | Proof của file mới dựa vào cùng object JS. File đã đọc lại từ SQLite có thể bị băm lại ở bước chọn bản đã lưu và ở bước mở reader. | Chọn bản `LOCAL_READY` trên màn nháp chỉ giữ key. Khi cần bytes, reader dùng proof của đúng actor, môi trường, phiên, khóa file, đường dẫn private, metadata và SHA-256. Proof chỉ sống trong tiến trình có watcher, bị bỏ khi app ra nền hoặc mất phiên. File đã restore qua restart, mất watcher hoặc sai metadata đi qua xác minh lại. SHA native và fallback đọc theo khối vẫn dùng, vault AES legacy vẫn đọc theo range xác thực. |

Với cùng (V) lần đọc trạng thái trong một lượt chạy liên tục, giảm (V-1) lần GET task và (V-1) lần mở journal của orchestrator so với vòng lặp cũ. Khi tiếp tục một phiên đã Complete từ màn upload và journal đã được nhận diện, bỏ thêm hai GET task lúc vào luồng truyền. Sau VERIFIED vẫn đọc metadata và kiểm task/ETag trước khi nộp. Worker chậm vẫn dùng cùng session và không có lượt tạo mới, PUT hay Complete do polling.

Với draft có sẵn SHA-256 và còn bytes cục bộ, bỏ một lần băm khi chọn lại ở màn nháp, rồi băm một lần trước upload nếu thiếu proof. Với file copy mới khi proof còn hợp lệ, một lần SHA-256 từ lúc copy phục vụ cả chuẩn bị và mở reader. Bản không hỗ trợ watcher sẽ xác minh bytes lại trước khi truyền. Fixture kiểm tra cả trường hợp bị sửa cùng size và timestamp khi nhận thông báo ghi, và trường hợp mất proof. Thời điểm giao event của watcher trên Android chưa được đo. Sau Complete đã xác nhận, đường đọc trạng thái không mở reader hay băm dữ liệu.

**Kiểm chứng Windows, Node v22.15.1** · Targeted 227/227, gồm worker chậm, dừng khi pause/logout/mất quyền, khôi phục qua journal, mất phản hồi Complete/mất mạng, đối chiếu checksum, video legacy AES và tách actor/môi trường. Lệnh full regression `node --test --test-concurrency=4 --test-reporter=dot tests/*.test.cjs` kết thúc mã 0. `npm run typecheck` và `git diff --check` qua. ADB nhận Note20 `RF8N81002TD`, Dev Client đang ở foreground, reverse 8081 có sẵn và Metro báo `packager-status:running`. Android E2E cho checkpoint, HTTP fixture Ubuntu và benchmark đều `NOT_RUN`. Kiểm tra trạng thái thiết bị không tác động vào phiên người dùng.

## Nhóm 2 · Kết luận theo từng lớp

| Vấn đề | BE_REQUIRED | BE_PROPOSED | FE_NECESSARY | FE_OPTIONAL | FE_REDUNDANT | Quyết định |
|---|---|---|---|---|---|---|
| GET task lặp | Scope, phân công hiện hành, trạng thái ghi, ETag/If-Match đúng tài nguyên. | Chưa cần thay đổi BE. | Đọc quyền sát PUT trực tiếp, giữ kiểm tra task trước submit và kiểm nguồn receipt. | GET khi mở màn nếu thiếu project, snapshot để copy offline. | Cặp GET liên tiếp lúc bắt đầu truyền có cùng mục đích kiểm tra. | **SIMPLIFY** cặp đầu. **KEEP** guard quanh PUT và submit. |
| SRT/telemetry | Video VERIFIED đúng task, DTO còn hỗ trợ mảng telemetry và cặp video. | Chưa cần sửa wire. | Đọc draft, vault, upload journal và payload replay legacy. | Tạo file SRT sidecar là capability BE riêng. | Đường tạo SRT mới và chuyển SRT mới của flow Operator hiện hành không có caller runtime. | **REMOVE** nhánh tạo mới sau khi kiểm tương thích. **KEEP** legacy. |
| Adapter đọc part | Part đúng số, bytes, ETag, checksum cuối và replay đúng. | Chưa cần sửa wire. | `openReader` lazy xác minh nguồn, giữ part đã ACK. | Fixture có thể giả lập reader. | Hai phương án input `parts` và `readRange` trên public workflow hiện chỉ phục vụ test. | **SIMPLIFY** API nội bộ, chuyển fixture rồi bỏ adapter. |
| Playback | Content xác thực, file VERIFIED, đúng Range/status và ETag. | Xác minh proxy triển khai bằng phép thử Range được cấp quyền. | Giữ kiểm nguồn, quyền, seek và detach trước khi dọn. | Full-download cho server trả 200 đủ điều kiện. | Chưa có bằng chứng fallback không còn cần. | **KEEP** stream. Đo để quyết định **SIMPLIFY** fallback. |
| Dung lượng nháp | Trạng thái upload, receipt và quyền đọc lại là bằng chứng từ BE. | Chưa cần API cleanup mới. | Bảo toàn dữ liệu pending, legacy, file đang dùng và chỉ dọn sau khi đối chiếu tham chiếu. | Retention cho orphan private và preview cache. | Phần dư chỉ xác định theo reference, lease và retention từng file. | **FIX** bằng policy riêng sau khi Owner duyệt. |

## A · GET task theo đường đi thực tế

Caller bình thường đi từ `app/(drone)/request-detail.tsx:104,306` đến màn upload với `projectId`. Nếu mở thiếu project, màn gọi GET task riêng tại `app/(drone)/upload.tsx:130–142`. Chọn video mới đi qua `preserve` và snapshot task tại `src/api/droneLocalFiles.ts:299–306,377–422`. Phiên đang chờ verify đọc upload session theo journal.

| Mốc | GET task FE | Contract và quyết định |
|---|---|---|
| Mở truyền mới | UI `upload.tsx:472–489` đọc task/version, kế tiếp workflow `droneDatasetWorkflow.ts:134–157` đọc để xác nhận đúng actor, project, trạng thái và ETag. | BE kiểm quyền trong POST tạo session. Có thể dùng một snapshot **online mới** đã kiểm ngay trong workflow để tránh cặp GET này. |
| Cấp/renew URL | `droneDatasetWorkflow.ts:255–294` gọi part-URLs với key/part list và đối soát receipt hết hạn. Không phát sinh GET task riêng. | BE kiểm quyền ghi khi cấp URL và giới hạn expiry. Renew giữ proof và generation hiện hành. |
| Mỗi PUT | Một GET task mỗi part chưa có ETag bền vững, ngay trước PUT ở `droneDatasetWorkflow.ts:303–327`. | Đây là guard FE cần thiết vì signed URL làm việc với storage trực tiếp. Khi phân công kết thúc, BE có thể từ chối API tiếp theo trong khi URL đã cấp vẫn còn hiệu lực. GET sát PUT giảm cửa sổ rủi ro, vẫn tồn tại cuộc đua giữa GET và PUT. |
| Complete và poll | `droneDatasetWorkflow.ts:232,331–335` đọc upload-session để lấy version và lưu Complete. Poll đọc cùng uploadId. | BE kiểm quyền khi Complete, state/expiry và upload-session version. Giữ đọc phiên và ledger. |
| Nộp và đọc lại | `upload.tsx:497–508` đọc task/version, Drone hợp lệ rồi POST. Đọc lại chi tiết dataset gọi thêm một GET task nếu đã đi tới bước kiểm nguồn. | Dữ liệu được nộp bằng task ETag hiện hành, kiểm quyền lại ở BE. Readback độc lập kiểm actor, project, scope và nguồn receipt. |

BE yêu cầu quyền upload theo assignment đang mở, task `ACCEPTED` hoặc `IN_PROGRESS` và chưa có nhiệm vụ bổ sung thay thế. Default 8 MiB/part, signed PUT 15 phút và session 24 giờ. Kích thước thực lấy từ session được trả về, số dưới đây tính theo source. [Task và submit](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.API/Controllers/SurveyV2Controller.cs#L122-L153), [Submit guards](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.API/Controllers/SurveyV2Controller.cs#L262-L280), [Assignment guard](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Implementations/Files/UploadPersistenceService.cs#L33-L39), [URL và Complete](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Services/Implementations/Files/UploadService.cs#L181-L272), [Kích thước part](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Options/UploadSessionOptions.cs#L5-L15)

| Video | Part | GET task từ bấm nộp đến POST | GET task từ màn chi tiết qua chọn file đến đọc lại | Tổng HTTP từ bấm nộp đến POST¹ |
|---|---:|---:|---:|---:|
| 100 MiB | 13 | 16 | 19 | 38 |
| 500 MiB | 63 | 66 | 69 | 138 |
| 1 GiB | 128 | 131 | 134 | 268 |

¹ Một video mới, không renew/retry, một trang eligible, lần poll đầu trả VERIFIED. Gồm (N+3) GET task, (N) PUT, một create, hai GET upload-session trước Complete, một part-URLs, một Complete, một poll, một GET metadata, một GET eligible và một submit. Mỗi poll thêm tăng một GET upload-session. Đọc lại đầy đủ sau POST thêm bốn GET, gồm hai dataset, một task và một coverage. Đây là số theo source, chưa đo RTT, network transport hoặc cấu hình Ubuntu.

**Ứng viên sửa** · `app/(drone)/upload.tsx`, `src/api/droneDatasetWorkflow.ts`, `tests/package6-drone-journal.test.cjs` và `tests/package6-drone-recovery-ui.test.cjs`. Đưa chọn version mới và kiểm quyền ban đầu về luồng transfer đang giữ guard. Dùng cùng snapshot tại điểm liền kề, theo actor/session/task, không dùng SQLite cache làm quyền ghi. Guard theo từng PUT vẫn áp dụng. Nghiệm thu bằng request trace và mô phỏng thu hồi hoặc đổi Operator trong lúc signed URL chưa hết hạn, stale ETag, renew, resume và submit cạnh tranh.

## B · SRT sidecar và telemetry

Hai caller `app/(drone)/upload.tsx:384` và `src/components/drone/OperatorLocalFiles.tsx:42–51` đều chọn video qua `preserve('VIDEO')`. `droneLocalFiles.ts:377–465` còn kiểm loại file, dự trù dung lượng và seal telemetry mới. Nhánh transport `TELEMETRY` nằm ở `droneDatasetWorkflow.ts:92,119–124` và `droneApi.ts:549–570`. Caller upload hiện chỉ truyền MP4. Dữ liệu cũ vẫn hiện diện ở `operatorUploadDraft.ts:6–12,42–62`, `upload.tsx:301–345`, union journal, các thao tác đối soát và reader vault. `pairs` còn đang được tạo cho video-only với `telemetryFileId:null` và time offset 0 tại `upload.tsx:506`.

BE nhận mảng telemetry rỗng, kiểm quan hệ pair và file thuộc task, rồi xử lý GPS/subtitle theo video gốc. Sidecar vẫn là capability riêng của BE. Dọn nhánh tạo mới chỉ giảm diện tích bảo trì. Việc giữ nguyên byte MP4 bảo toàn subtitle và GPS nhúng. [Dataset validation](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.Dataset.cs#L85-L157), [Handoff video-only và GPS](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/deploy/fe-handoff/OPERATOR-DATASET-RETRY.md#L154-L160)

**Ứng viên sửa** · Giới hạn writer `preserve` của `src/api/droneLocalFiles.ts` cho video mới, sau khi chuyển fixture tự tạo SRT sang bản ghi legacy hợp lệ. Giữ `sealFile` cho đường phục hồi legacy thực sự cần, `checkedVault`, `mediaVaultAccess`, `telemetryKey`, `timeOffset`, parser journal và exact replay. Chỉ thu hẹp nhánh tạo session telemetry trong `src/api/droneDatasetWorkflow.ts` và `src/api/droneApi.ts` sau khi kiểm rằng intent SRT cũ vẫn có đường đối soát/cancel hợp lệ. Nghiệm thu bằng draft có SRT/vault cũ qua restart, checksum/range legacy, mất phản hồi và replay cũ. Video mới vẫn dùng payload video-only và file MP4 có track nhúng giữ nguyên hash.

## C · Adapter đọc part

Caller runtime duy nhất dùng `openReader` tại `app/(drone)/upload.tsx:484–493`. `droneDatasetWorkflow.ts:92–101,202–207,245–254` hiện nhận thêm `parts` và `readRange` trực tiếp, có caller trong `tests/package6-drone-journal.test.cjs:330–358`. Cả ba đi vào một vòng PUT, cùng cơ chế part journal và renew. BE dùng danh sách part number khi cấp URL, ETag và SHA-256 khi Complete. FE định nghĩa interface đọc bytes. [Handoff multipart](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/deploy/fe-handoff/OPERATOR-DATASET-RETRY.md#L18-L116), [Complete persistence](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Implementations/Files/UploadPersistenceService.cs#L441-L503)

**Ứng viên sửa** · `src/api/droneDatasetWorkflow.ts` và `tests/package6-drone-journal.test.cjs`. Chuyển fixture sang `openReader` trả range giả lập với offset/length, giữ đường xác minh chỉ đọc riêng. Sau khi mọi fixture chạy qua cùng interface mới, bỏ `parts` và input `readRange`. Kiểm part cuối ngắn, bytes sai, open reader một lần, resume bỏ qua part đã ACK, renew, Complete và legacy AES. Lợi ích là bảo trì, vì runtime đã dùng đường đọc hiện hành.

## D · Playback và fallback MP4 đầy đủ

Chuỗi caller là `request-detail.tsx:316` → `OperatorSubmittedVideos.tsx:125–148` → `operatorVideoReadback.ts:70–84` → `operatorVideoCache.ts:41–93` → `VideoPreview.tsx:40–43,138–142`. FE kiểm dataset/file và probe `Range: bytes=0-0` bằng Bearer. `206` được kiểm `Content-Range`, `Content-Length`, MIME và đúng một byte rồi giao `expo-video` source progressive có headers, native controls và tắt cache của player. Player dùng cùng endpoint có quyền cho seek. Kết quả seek Android 9 cần kiểm thực tế.

BE đặt `private, no-store`, đọc file `VERIFIED` theo quyền và kiểm strong ETag. Range hợp lệ trả `206`. Range sai trả `416` và `Content-Range: bytes */size`. Nếu If-Range sai, BE trả `200` đầy đủ. `401`, `403`, `404` và `416` hiện dừng FE để xử lý lỗi. FE chỉ fallback từ response `200` khớp MIME và size. [Content controller](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.API/Controllers/UploadsController.cs#L189-L238), [Quyền và đọc range](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Services/Implementations/Files/UploadService.cs#L335-L400)

Fallback hủy body probe rồi phát sinh GET tải toàn MP4, giữ thêm một bản private trong cache bên cạnh bản nháp nếu nháp vẫn còn. `operatorVideoCache.ts:97–171` giới hạn một preview fallback trong tiến trình. Đường đóng tháo player trước khi dọn. Lần mở lại đi từ đầu và có thể tải lại toàn bộ nếu vẫn nhận 200. Caller runtime duy nhất dùng cache riêng của Operator. Thư mục preview có thể sót nếu tiến trình kết thúc đột ngột và được dọn khi lần fallback kế tiếp bắt đầu. Sau download FE kiểm size/MIME và đối chiếu nguồn theo metadata hiện hành.

**Ứng viên sửa** · Ưu tiên kiểm proxy Ubuntu và Android 9 bằng file fixture VERIFIED với Range đầu/giữa/cuối, `200`/ `206`/ `416`, tua xa, token hết hạn, logout, mất quyền giữa chừng và disk thấp. Nếu thống kê xác nhận 206 ổn định, giữ streaming mặc định và cân nhắc để người dùng chủ động chọn tải đầy đủ khi 200. File dự kiến nếu duyệt gồm `operatorVideoCache.ts`, `OperatorSubmittedVideos.tsx`, `VideoPreview.tsx` và `tests/operator-video-playback.test.cjs`.

## E · Vòng đời private media và đề xuất retention

**Source FE** · `droneLocalFiles.ts:34–40,339–375,414–465` đặt private MP4 và `.partial` theo UUID. DB được ghi trước copy, sau đó publish rồi lưu checksum. Copy lỗi hoặc app bị dừng có thể để `.partial`, bản publish chưa hash, hoặc row thiếu file. Màn upload chỉ giữ một `videoKey` trong nháp, đổi clip không dọn bản cũ. Một file rời nháp đang mở vẫn có thể nằm trong danh sách tệp, một journal hoặc vault khác của Operator. `operatorUploadDraft.ts:42–62`, `droneTaskJournal.ts:195–216,236–304` và `operatorVideoCache.ts:97–171` là các điểm tra reference và lease.

**Source BE** · `VERIFIED` xác nhận file, `DATASET_CONFIRMED` cùng đọc lại cung cấp bằng chứng dataset. Finish, review và bằng chứng Owner có vòng đời riêng. Phiên chưa rõ Complete hoặc cancel cần đọc trạng thái và đối soát đúng key, version và receipt trước khi cân nhắc hết nhu cầu giữ file. [Session và verification](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Implementations/Files/UploadPersistenceService.cs#L692-L745), [Dataset readback](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/325d4092046e8ae1c5e4d9b48708e815edd3af79/RoadGuardSystem.Repositories/Implementations/Surveys/SurveyV2PersistenceService.Dataset.cs#L225-L253)

| Tình huống | Đề xuất khi Owner duyệt policy |
|---|---|
| Preview | Giữ dispose hiện hành khi detach xong. Quét phần preview sót sau restart khi không có player/download lease. Có thể cách ly 24 giờ trước khi thu hồi phần còn lại. |
| `.partial` và copy lỗi | Mốc tối thiểu đề xuất 7 ngày. Chỉ xét khi không có writer, không có bản có thể hoàn tất/khôi phục cần giữ và đã qua đối chiếu reference. |
| Video bị thay thế hoặc private file chưa có row | Lập danh sách dry-run theo UUID và đường dẫn canonical, đối chiếu toàn bộ draft, journal, vault reference và danh sách file tái sử dụng. Mốc tối thiểu đề xuất 30 ngày cho bản hoàn chỉnh đã được phân loại orphan hoặc được Owner đánh dấu bỏ. |
| Draft đã gửi | Giữ tối thiểu 30 ngày kể từ receipt cùng readback hợp lệ. Xét thêm evidence hold, việc playback/review/supplement, reference còn lại và chính sách Owner trước khi dọn. |
| Draft đang gửi, phiên chưa rõ kết quả, vault AES, file gốc, evidence | **KEEP**. Tuổi file không đủ làm căn cứ dọn. |

**Cơ chế an toàn** · Dry-run theo app-private root, nhận diện đúng schema và partition. Lập reference từ mọi draft và journal hiện có, gồm key, URI, upload/file ID, trạng thái, receipt và link vault. Sai schema hoặc chưa đọc hết thì giữ file. Kiểm lock chung theo actor/environment/file qua các session để tránh chạy cùng preserve, hash, upload hoặc preview. Ngay trước cách ly cùng ổ, kiểm lại revision/reference trong giao dịch với ownership và lease. Lưu trạng thái cleanup bền vững để restart có thể đối chiếu phần đã đổi tên, phục hồi file có reference mới và chỉ finalize khi đủ điều kiện. Dữ liệu thật chưa bị dọn trong giai đoạn 2.

**Ứng viên sửa** · `src/api/droneLocalFiles.ts`, `src/api/operatorUploadDraft.ts`, `src/api/droneTaskJournal.ts`, `src/api/operatorVideoCache.ts` và fixture lifecycle tương ứng. Nghiệm thu dry-run với copy lỗi, tiến trình bị dừng ở từng mốc, nháp bị thay video, hai session cùng actor, tài khoản/môi trường khác, Complete/cancel chưa rõ, receipt mismatch, live upload/player và legacy vault. Chỉ cấp quyền xóa sau khi Owner duyệt retention và phạm vi.

## Thứ tự đề xuất

1. Duyệt giảm cặp GET đầu luồng và giữ guard trước PUT. Đây là phần giảm request có thể triển khai cùng các API hiện hành.
2. Duyệt đơn giản hóa adapter part khi cần giảm bảo trì. Xử lý nhánh SRT tạo mới riêng vì còn tương thích nháp, journal và vault cũ.
3. Giữ playback hiện hành cho đến khi có chứng cứ Range và seek trên Ubuntu/Android 9. Duyệt cleanup theo policy riêng sau dry-run retention.
